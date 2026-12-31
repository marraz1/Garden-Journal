import type { Locale } from "@/i18n/routing";
import { APP_AGENT_BASE_PATH } from "./network";
import type { AssistantToolHandler, CarePlanApproval, UndoTarget } from "./handlers";
import type { CarePlanSuggestion } from "@/lib/care/app-plan";
import { carePlanFiltersSchema, type CarePlanFilters } from "@/lib/validation";
import type { PlanView, SavedPlan } from "./care-review";
import { withTurnContext } from "./turn-context";
import { loadSetup, parsePrefs, readPrefsRaw, type AiPrefs, type AiSetup } from "./ai-storage";
import {
  buildConfirmItems,
  changesIn,
  confirmationDecision,
  hasOwnReview,
  previewHidesDetail,
  toolsInRequest,
  type ConfirmRequestItem,
  type NameIndex,
  type PendingConfirmation,
} from "./confirmation";
import { can } from "@/lib/permissions";
import type { MemberRole } from "@/db/schema";
import type { ActionResult } from "@/lib/action-result";
import {
  ASSISTANT_TOOLS,
  changesData,
  engineEffect,
  toolsForRole,
  type AssistantToolSpec,
} from "./tools";
import {
  retryLimitResult,
  toModelResult,
  unknownOutcomeResult,
  viewOnlyResult,
} from "./tool-result";
import {
  classifyError,
  MAX_ACTION_RETRIES,
  MODEL_TIMEOUT_MS,
  RuntimeLoadError,
  TurnTimeoutError,
  type ChatErrorKind,
} from "./chat-errors";

export type { ChatErrorKind } from "./chat-errors";

/**
 * The assistant conversation (AI-10, #336): messages, progress steps, stop and new chat.
 *
 * Where it lives: one controller in `AssistantProvider` (the app shell), so the chat survives
 * page changes and closing the window (and AI-22 docking). It is plain TypeScript with no React,
 * so scripted conversations can be tested without a DOM.
 *
 * Privacy (R7): the conversation exists only in this object, in memory. It is never written to
 * storage and never sent to our server. The model call goes from the browser straight to the
 * provider the user chose, carrying the user's key (read through `ai-storage` only). The only
 * requests to our own origin are the engine's GETs for the public manifest and network, and the
 * tool server actions, which carry the model's tool arguments and the garden id, nothing else.
 * `conversation.test.ts` pins this at the fetch level.
 *
 * Stop: the engine has no stop API (docs/decisions/ai-01-agent-engine.md). `llm.chat` is wrapped
 * once per engine to merge our `AbortSignal`, as the demo does. After a stop the session is
 * retired and the next message builds a fresh engine that inherits the finished turns, so a run
 * that is still waiting for a server action can never act on the new turn.
 */

/**
 * `stopped`: the turn ended (Stop, error) while the step was still running.
 * `declined`: the user pressed Decline on the confirmation card; nothing was changed.
 */
export type StepStatus = "running" | "done" | "failed" | "stopped" | "declined";

/** One thing the assistant did this turn. Only a tool name: no arguments, no JSON. */
export interface ChatStep {
  id: string;
  /** Registry name such as `get_garden_state`. The UI turns it into a sentence in the app language. */
  tool: string;
  status: StepStatus;
  /**
   * The step changed something the user can take back (AI-15): `available` shows an Undo button,
   * `working` while it runs, `done` once taken back, `failed` when it could not be (the button
   * returns so it can be tried again), `unavailable` when it can never work (no button).
   */
  undo?: UndoState;
  /** Why the last Undo did not work: an `errors.*` key, shown instead of the generic note. */
  undoError?: string;
  /** The `errors.*` key of the server action's refusal, when it answered `ok: false` (AI-12). */
  error?: string;
}

/**
 * What the app itself adds under an assistant message (AI-20), drawn from tool results and never
 * from the model's words: tasks it saved from a care plan, and plans shown as a read-only list.
 */
export interface AssistantExtras {
  saved?: SavedPlan;
  plans?: PlanView[];
}

export type UndoState = "available" | "working" | "done" | "failed" | "unavailable";

export type ChatMessage =
  | ({
      id: string;
      role: "assistant";
      kind: "text";
      text: string;
      steps: ChatStep[];
    } & AssistantExtras)
  /** Said after Stop: what was already saved stays saved. */
  | ({ id: string; role: "assistant"; kind: "stopped"; steps: ChatStep[] } & AssistantExtras)
  | ({
      id: string;
      role: "assistant";
      kind: "error";
      error: ChatErrorKind;
      steps: ChatStep[];
      /** The question that failed is kept and sent again once the key is fixed (AI-12). */
      kept?: boolean;
    } & AssistantExtras)
  | { id: string; role: "user"; text: string };

export interface ChatSnapshot {
  messages: readonly ChatMessage[];
  /** A turn is running: the send button is a stop button. */
  busy: boolean;
  /** Steps of the running turn. Empty when idle. */
  steps: readonly ChatStep[];
  /**
   * A change is waiting for the user to press Confirm or Decline (AI-14). Only the buttons answer
   * it: nothing typed in the box does. At most one at a time; null otherwise.
   */
  pending: PendingConfirmation | null;
}

/** The two runtime classes the controller needs. Injectable so tests can load them from disk. */
export interface RuntimeModules {
  // The vendored runtime is untyped JavaScript.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  Engine: new (options: Record<string, unknown>) => any;
  TraceBus: new () => any;
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

export interface ConversationDeps {
  loadRuntime: () => Promise<RuntimeModules>;
  getSetup: () => AiSetup | null;
  getGardenId: () => string | null;
  /** The user's role in the active garden. Unknown is treated as a viewer: read tools only. */
  getRole: () => MemberRole | null;
  /** The assistant preferences, read at the moment a change is about to run. */
  getPrefs: () => AiPrefs;
  /** Builds the care plan for a review card (AI-20). Default: the `suggestCarePlan` server action. */
  buildPlan: (
    gardenId: string,
    locale: string,
    filters: CarePlanFilters | undefined,
  ) => Promise<ActionResult<CarePlanSuggestion>>;
  /** Names of the garden's beds, plants, objects and tasks, for the confirmation card. Best effort. */
  loadNames: (gardenId: string) => Promise<NameIndex>;
  /** Folder the engine reads `agent-manifest.json` from. */
  originUrl: () => string;
  /** Loaded on the first message: the handlers pull in the server actions. */
  loadHandlers: () => Promise<Record<string, AssistantToolHandler>>;
  tools: readonly AssistantToolSpec[];
  /**
   * Called after the assistant saved a change or an undo ran, so the page behind the window shows
   * it without a reload (the app passes `router.refresh`). Must not throw.
   */
  onGardenChanged: () => void;
  /** How long one model call may wait for its answer. */
  timeoutMs: number;
}

const RUNTIME_DIR = "/agent/runtime";

/** The default loader: the runtime is a static asset the bundler must leave alone. Browser only. */
export async function loadBrowserRuntime(): Promise<RuntimeModules> {
  const [engine, trace] = await Promise.all([
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${RUNTIME_DIR}/engine.js`),
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${RUNTIME_DIR}/trace.js`),
  ]);
  return { Engine: engine.Engine, TraceBus: trace.TraceBus };
}

/** How long the card waits for the garden's names before it shows ids it cannot name. */
const NAMES_TIMEOUT_MS = 4000;

/**
 * Names for the confirmation card, from the same server action the model reads
 * (`requireGardenAccess(view)` inside). Best effort: on a failure or a slow answer the card still
 * shows every argument.
 */
async function loadGardenNames(gardenId: string): Promise<NameIndex> {
  const [{ getAssistantGardenState }, { namesFromGardenState }] = await Promise.all([
    import("@/actions/assistant"),
    import("./confirmation"),
  ]);
  const result = await Promise.race([
    getAssistantGardenState(gardenId),
    new Promise<null>((r) => setTimeout(() => r(null), NAMES_TIMEOUT_MS)),
  ]);
  return result && result.ok ? namesFromGardenState(result.data) : new Map();
}

/** Undo refusals that retrying cannot fix (`errors.*` keys). Other failures may be transient. */
const PERMANENT_UNDO_ERRORS: ReadonlySet<string> = new Set(["undoUnavailable", "notFound"]);

class StoppedError extends Error {
  constructor() {
    super("stopped");
    this.name = "StoppedError";
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Session {
  signature: string;
  gardenId: string;
  engine: any;
  /** Aborted by Stop. Replaced for each turn; a retired session keeps its aborted one. */
  stop: AbortController;
  locale: Locale;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

interface Run {
  id: number;
  /** Failed server-action attempts this turn, by tool (a changed argument does not reset it) (AI-12 retry limit). */
  failures: Map<string, number>;
  /** Changes this user turn has already asked about (or run). From the second on, the card is forced. */
  changes: number;
  session: Session | null;
  /** What the user ticked on the review card. Set only by `answerReview`; read once by the save. */
  approval: CarePlanApproval | null;
  /** The plan could not be built for a review card: the save reports this instead of running. */
  reviewError: string | null;
  /** Plans to draw as read-only lists under the final message (a viewer's preview, an empty plan). */
  plans: PlanView[];
  /** What this turn saved from care plans; drawn under the final message. */
  saved: SavedPlan | null;
}

/** Joins two abort signals; the first to fire wins. */
function eitherSignal(a: AbortSignal | undefined, b: AbortSignal): AbortSignal {
  if (!a) return b;
  const either = new AbortController();
  const follow = (s: AbortSignal) => either.abort(s.reason);
  if (a.aborted) follow(a);
  else if (b.aborted) follow(b);
  else {
    a.addEventListener("abort", () => follow(a), { once: true });
    b.addEventListener("abort", () => follow(b), { once: true });
  }
  return either.signal;
}

/** Identifies a saved setup without keeping the key apart from it: compared, never shown. */
function setupSignature(setup: AiSetup): string {
  return JSON.stringify([setup.router, setup.model, setup.key]);
}

export class ConversationController {
  private snapshot: ChatSnapshot = { messages: [], busy: false, steps: [], pending: null };
  /** Settles the engine's question: true runs the change, false cancels it. */
  private pendingResolve: ((accepted: boolean) => void) | null = null;
  private listeners = new Set<() => void>();
  private session: Session | null = null;
  private run: Run | null = null;
  private runSeq = 0;
  private idSeq = 0;
  /** Finished turns handed to the next engine after a stop or a change of setup. */
  private carriedHistory: unknown[] = [];
  /** What each Undo button takes back, by step id. Ids stay here; the snapshot only carries the state. */
  private undoTargets = new Map<string, { tool: string; target: UndoTarget; gardenId: string }>();
  /** Told to the model with the next message: things it cannot see (an Undo press). */
  private turnNotes: string[] = [];
  /** The question whose turn ended with a rejected key, and the setup that was rejected. */
  private failedQuestion: { text: string; setup: string; kind: ChatErrorKind } | null = null;
  private readonly deps: ConversationDeps;

  constructor(deps: Partial<ConversationDeps> & Pick<ConversationDeps, "getGardenId">) {
    this.deps = {
      loadRuntime: loadBrowserRuntime,
      getSetup: () => loadSetup(),
      getRole: () => null,
      getPrefs: () => parsePrefs(readPrefsRaw()),
      loadNames: loadGardenNames,
      buildPlan: async (gardenId, locale, filters) =>
        (await import("@/actions/care-plan")).suggestCarePlan(gardenId, locale, filters),
      originUrl: () => `${location.origin}${APP_AGENT_BASE_PATH}`,
      loadHandlers: async () => (await import("./handlers")).ASSISTANT_HANDLERS,
      tools: ASSISTANT_TOOLS,
      onGardenChanged: () => {},
      timeoutMs: MODEL_TIMEOUT_MS,
      ...deps,
    };
  }

  // useSyncExternalStore contract: a stable snapshot object until something changes.
  getSnapshot = (): ChatSnapshot => this.snapshot;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private update(patch: Partial<ChatSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of [...this.listeners]) l();
  }

  private nextId(prefix: string) {
    return `${prefix}${++this.idSeq}`;
  }

  private append(message: ChatMessage) {
    this.update({ messages: [...this.snapshot.messages, message] });
  }

  /**
   * Sends a message. Returns false (and changes nothing) for an empty message or while a turn is
   * running; otherwise the promise settles when the turn ends, is stopped or fails.
   */
  async send(text: string, options: { locale: Locale }): Promise<boolean> {
    const message = text.trim();
    if (message === "" || this.run) return false;
    this.dropKept();
    return this.runTurn(message, options.locale, true);
  }

  /**
   * After a rejected key (AI-12): when the saved setup now differs from the one that failed, the
   * question that failed is sent again without typing it. The old error line goes; the user's
   * message stays where it was. Returns true when a turn started.
   */
  resumeAfterKeyFix(options: { locale: Locale }): boolean {
    const failed = this.failedQuestion;
    const setup = this.deps.getSetup();
    if (!failed || failed.kind !== "keyRejected" || this.run) return false;
    if (!setup || setupSignature(setup) === failed.setup) return false;
    return this.resend(failed.text, options.locale);
  }

  /** "Try again" after the runtime failed to load: sends the kept question again. */
  retryKept(options: { locale: Locale }): boolean {
    const failed = this.failedQuestion;
    if (!failed || failed.kind !== "runtimeLoad" || this.run) return false;
    return this.resend(failed.text, options.locale);
  }

  private resend(text: string, locale: Locale): boolean {
    this.failedQuestion = null;
    const last = this.snapshot.messages.at(-1);
    if (last?.role === "assistant" && last.kind === "error" && last.kept) {
      this.update({ messages: this.snapshot.messages.slice(0, -1) });
    }
    void this.runTurn(text, locale, false);
    return true;
  }

  /** The kept question is abandoned: no older error line may promise to send it. */
  private dropKept() {
    this.failedQuestion = null;
    if (
      this.snapshot.messages.some((m) => m.role === "assistant" && m.kind === "error" && m.kept)
    ) {
      this.update({
        messages: this.snapshot.messages.map((m) =>
          m.role === "assistant" && m.kind === "error" && m.kept ? { ...m, kept: undefined } : m,
        ),
      });
    }
  }

  private async runTurn(message: string, locale: Locale, showQuestion: boolean): Promise<boolean> {
    const options = { locale };
    const run: Run = {
      id: ++this.runSeq,
      failures: new Map(),
      changes: 0,
      session: null,
      approval: null,
      reviewError: null,
      plans: [],
      saved: null,
    };
    this.run = run;
    if (showQuestion) this.append({ id: this.nextId("u"), role: "user", text: message });
    this.update({ busy: true, steps: [], pending: null });

    try {
      const setup = this.deps.getSetup();
      if (!setup) return this.fail(run, "notConnected");
      const gardenId = this.deps.getGardenId();
      if (!gardenId) return this.fail(run, "noGarden");

      const session = await this.ensureSession(setup, gardenId, run);
      if (this.run !== run) return true; // stopped or reset while the engine loaded
      session.stop = new AbortController();
      session.locale = options.locale;
      run.session = session;

      const result = await session.engine.runTurn(
        withTurnContext(options.locale, this.deps.getRole(), message, this.takeTurnNotes()),
      );
      if (this.run !== run) return true;
      const answer = typeof result?.text === "string" ? result.text.trim() : "";
      if (answer === "") return this.fail(run, "empty");
      this.finish(run, {
        id: this.nextId("a"),
        role: "assistant",
        kind: "text",
        text: answer,
        steps: [],
      });
    } catch (error) {
      if (this.run !== run) return true;
      this.fail(run, error instanceof StoppedError ? "generic" : classifyError(error), message);
    }
    return true;
  }

  private fail(run: Run, error: ChatErrorKind, question?: string): boolean {
    if (this.run === run) {
      // A rejected key keeps the question (sent again once the setup changes); so does a runtime
      // that did not load (sent again on "Try again").
      const kept = (error === "keyRejected" || error === "runtimeLoad") && question !== undefined;
      const setup = this.deps.getSetup();
      this.failedQuestion =
        kept && setup ? { text: question, setup: setupSignature(setup), kind: error } : null;
      this.finish(run, {
        id: this.nextId("a"),
        role: "assistant",
        kind: "error",
        error,
        steps: [],
        ...(this.failedQuestion ? { kept: true } : {}),
      });
    }
    return true;
  }

  /** Ends the turn: the steps move onto the final message and the box goes back to Send. */
  private finish(run: Run, message: ChatMessage) {
    if (this.run !== run) return;
    this.run = null;
    this.settlePending(false);
    const steps = this.snapshot.steps.map((s) =>
      s.status === "running" ? { ...s, status: "stopped" as const } : s,
    );
    const extras: AssistantExtras = {
      ...(run.plans.length > 0 ? { plans: run.plans } : {}),
      ...(run.saved ? { saved: run.saved } : {}),
    };
    this.update({
      messages: [...this.snapshot.messages, { ...message, steps, ...extras } as ChatMessage],
      busy: false,
      steps: [],
      pending: null,
    });
  }

  /**
   * Stops the running turn at once: the model call is aborted, no further tool starts, and the
   * assistant says what was already saved stays saved. A server action already in flight cannot be
   * recalled; its result is ignored.
   */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.retireSession(true);
    this.finish(run, { id: this.nextId("a"), role: "assistant", kind: "stopped", steps: [] });
  }

  /** New chat, or the active garden changed: stops any work and forgets the conversation. */
  reset(): void {
    this.run = null;
    this.failedQuestion = null;
    this.settlePending(false);
    this.retireSession(false);
    this.carriedHistory = [];
    this.undoTargets.clear();
    this.turnNotes = [];
    this.update({ messages: [], busy: false, steps: [], pending: null });
  }

  private takeTurnNotes(): string[] {
    const notes = this.turnNotes;
    this.turnNotes = [];
    return notes;
  }

  /**
   * The Undo button of a finished step (AI-15). Runs the tool's undo through its server action,
   * which checks access again. Only a step of a finished message can be undone, once at a time.
   */
  async undo(stepId: string): Promise<void> {
    const entry = this.undoTargets.get(stepId);
    const current = this.findStep(stepId);
    if (!entry || !current || (current.undo !== "available" && current.undo !== "failed")) return;
    if (entry.gardenId !== this.deps.getGardenId()) return;
    this.setUndo(stepId, "working");
    let ok = false;
    let error: string | undefined;
    try {
      const handlers = await this.deps.loadHandlers();
      const run = handlers[entry.tool]?.undo?.run;
      const result = run ? await run(entry.target, { gardenId: entry.gardenId }) : null;
      ok = result?.ok === true;
      if (result && result.ok === false) error = result.error;
    } catch {
      ok = false;
    }
    // New chat or a garden switch may have come meanwhile; the step is gone then.
    if (!this.findStep(stepId)) return;
    if (ok) {
      this.setUndo(stepId, "done");
      this.undoTargets.delete(stepId);
      this.turnNotes.push(
        "The user pressed Undo: the task you last marked done was reopened and the next occurrence that was created for it was removed. It is an open task again.",
      );
      this.notifyChanged();
    } else if (error && PERMANENT_UNDO_ERRORS.has(error)) {
      // Trying again can never work (the next occurrence was changed): no button any more.
      this.undoTargets.delete(stepId);
      this.setUndo(stepId, "unavailable", error);
    } else {
      this.setUndo(stepId, "failed", error);
    }
  }

  private notifyChanged() {
    try {
      this.deps.onGardenChanged();
    } catch {
      // A failed refresh must never break the chat; the next navigation shows the change.
    }
  }

  private findStep(stepId: string): ChatStep | undefined {
    for (const m of this.snapshot.messages) {
      if (m.role === "user") continue;
      const step = m.steps.find((s) => s.id === stepId);
      if (step) return step;
    }
    return undefined;
  }

  private setUndo(stepId: string, undo: UndoState, undoError?: string) {
    this.update({
      messages: this.snapshot.messages.map((m) =>
        m.role === "user" || !m.steps.some((s) => s.id === stepId)
          ? m
          : ({
              ...m,
              steps: m.steps.map((s) => (s.id === stepId ? { ...s, undo, undoError } : s)),
            } as ChatMessage),
      ),
    });
  }

  private retireSession(keepHistory: boolean) {
    const session = this.session;
    this.session = null;
    if (!session) return;
    session.stop.abort(new StoppedError());
    if (keepHistory && Array.isArray(session.engine.history)) {
      this.carriedHistory = [...session.engine.history];
    }
  }

  private async ensureSession(setup: AiSetup, gardenId: string, run: Run): Promise<Session> {
    // A different key, model, provider or garden means a different engine; the finished turns carry over.
    // The tool set depends on the role, so a role change builds a new engine too (history carries over).
    const toolNames = toolsForRole(this.deps.getRole() ?? "viewer", this.deps.tools).map(
      (t) => t.name,
    );
    const signature = JSON.stringify([setup.router, setup.model, setup.key, gardenId, toolNames]);
    if (this.session && this.session.signature === signature) return this.session;
    if (this.session) this.retireSession(true);

    let runtime: RuntimeModules;
    try {
      runtime = await this.deps.loadRuntime();
    } catch (error) {
      throw new RuntimeLoadError(error);
    }
    const { Engine, TraceBus } = runtime;
    const trace = new TraceBus();
    const engine = new Engine({
      originUrl: this.deps.originUrl(),
      trace,
      sandboxWorkerUrl: `${RUNTIME_DIR}/sandbox-worker.js`,
      byokKey: setup.key,
      routerOverride: setup.router,
      modelOverride: setup.model,
    });
    const session: Session = {
      signature,
      gardenId,
      engine,
      stop: new AbortController(),
      locale: "lt",
    };
    trace.addEventListener("event", (event: Event) =>
      this.onTrace(session, (event as CustomEvent).detail),
    );
    const [handlers] = await Promise.all([this.deps.loadHandlers(), engine.loadTop()]);
    this.wrapModelCalls(session);
    this.registerTools(session, handlers);
    // The engine asks here before it runs a tool registered as irreversible (all that change data).
    engine.onActionConfirm = (items: ConfirmRequestItem[]) => this.askBeforeChange(session, items);
    if (this.run !== run) return session; // discarded by the caller; never stored
    engine.history = [...this.carriedHistory];
    this.carriedHistory = [];
    this.session = session;
    return session;
  }

  /** Merges our stop signal into every model call of the top agent. */
  private wrapModelCalls(session: Session) {
    const llm = session.engine.top?.llm;
    if (!llm || typeof llm.chat !== "function") throw new Error("engine has no model client");
    const chat = llm.chat.bind(llm);
    llm.chat = async (args: { signal?: AbortSignal }) => {
      const stop = session.stop;
      if (stop.signal.aborted) throw new StoppedError();
      // No answer within the limit ends the call (R3.5). Our own controller, not AbortSignal.timeout,
      // so a timeout can be told from a stop.
      const limit = new AbortController();
      const timer = setTimeout(() => limit.abort(new TurnTimeoutError()), this.deps.timeoutMs);
      try {
        const signal = eitherSignal(eitherSignal(args?.signal, stop.signal), limit.signal);
        return await chat({ ...args, signal });
      } catch (error) {
        // A stop wins over whatever error the aborted request produced.
        if (stop.signal.aborted) throw new StoppedError();
        if (limit.signal.aborted) throw new TurnTimeoutError();
        throw error;
      } finally {
        clearTimeout(timer);
      }
    };
  }

  /** Registers every implemented tool. The garden comes from the session, never from the model. */
  private registerTools(session: Session, handlers: Record<string, AssistantToolHandler>) {
    const { engine } = session;
    const scope = { base: engine.top.base, network: engine.top.network.name };
    for (const tool of toolsForRole(this.deps.getRole() ?? "viewer", this.deps.tools)) {
      const handler = handlers[tool.name];
      if (!handler) continue; // a test pins that this cannot happen
      engine.actions.register(scope, {
        name: tool.name,
        description: tool.description,
        effect: engineEffect(tool),
        inputSchema: handler.inputSchema,
        execute: async (args: Record<string, unknown>) => {
          // After Stop no further tool is started, even when the model's reply was already in.
          if (session.stop.signal.aborted) throw new StoppedError();
          // The role is checked again at call time: it may have changed since the engine was built.
          // The server action stays the authority (it also refuses when this page does not know yet).
          if (!can(this.deps.getRole() ?? "viewer", tool.action)) {
            const refused = viewOnlyResult();
            this.markToolOutcome(session, tool.name, false, "viewOnly");
            return refused;
          }
          // A failed action is repeated at most MAX_ACTION_RETRIES times per turn (R3.5): past that
          // the server action is not called and the model is told to stop and report it.
          const run = this.run?.session === session ? this.run : null;
          const attempt = tool.name;
          if (run && (run.failures.get(attempt) ?? 0) > MAX_ACTION_RETRIES) {
            this.markToolOutcome(session, tool.name, false, "retryLimit");
            return retryLimitResult();
          }
          // What the user approved on the review card is handed over once, and only to the tool that
          // owns that card. Nothing the model sent can reach it.
          const approval = tool.ownReview && run ? run.approval : null;
          const reviewError = tool.ownReview && run ? run.reviewError : null;
          if (run) {
            run.approval = null;
            run.reviewError = null;
          }
          const canEdit = can(this.deps.getRole() ?? "viewer", "editContent");
          let outcome;
          let raw: ActionResult<unknown> | null = null;
          try {
            raw = await handler.execute(args, {
              gardenId: session.gardenId,
              locale: session.locale,
              canEdit,
              approval,
              reviewError,
              onPlan: (plan, filters) => this.offerPlan(run, plan, filters, canEdit),
              onSaved: (saved) => {
                if (run) run.saved = mergeSaved(run.saved, saved);
              },
            });
            outcome = toModelResult(raw);
          } catch {
            outcome = unknownOutcomeResult();
          }
          const target = raw?.ok === true ? (handler.undo?.target(raw.data) ?? null) : null;
          if (!outcome.ok && run) run.failures.set(attempt, (run.failures.get(attempt) ?? 0) + 1);
          this.markToolOutcome(
            session,
            tool.name,
            outcome.ok,
            outcome.ok ? undefined : outcome.error,
            target && {
              tool: tool.name,
              target,
              gardenId: session.gardenId,
            },
          );
          // A saved change (or one whose result is unknown) may show on the page behind the window.
          if (changesData(tool) && (outcome.ok || outcome.saved === "unknown"))
            this.notifyChanged();
          return outcome;
        },
      });
    }
  }

  /**
   * The engine's question before a change runs. Resolves true to run it, false to cancel (the model
   * is then told the user declined). With the switch off a single change runs at once; saving
   * several things always asks. Only `answer()` settles it: no text typed in the chat can.
   */
  private async askBeforeChange(session: Session, items: ConfirmRequestItem[]): Promise<boolean> {
    if (this.run?.session !== session || session.stop.signal.aborted) return false;
    // A role that no longer allows the change is refused by the handler; do not ask about it.
    const role = this.deps.getRole() ?? "viewer";
    if (toolsInRequest(items, this.deps.tools).some((t) => !can(role, t.action))) return true;
    // A tool with its own review card (AI-20) is reviewed alone, on that card, whatever the switch says.
    if (hasOwnReview(items, this.deps.tools)) {
      return items.length === 1 ? this.reviewCarePlan(session, items[0]) : false;
    }
    // Counted before any await, so calls made together in one model step are numbered in order.
    const run = this.run;
    const earlier = run.changes;
    run.changes += changesIn(items, this.deps.tools);
    const { ask, forced } = confirmationDecision(
      items,
      this.deps.getPrefs(),
      this.deps.tools,
      earlier,
    );
    if (!ask) return true;

    let names: NameIndex = new Map();
    try {
      names = await this.deps.loadNames(session.gardenId);
    } catch {
      // The card still shows every argument; ids it cannot name are marked as not found.
    }
    // Stop, New chat or a garden switch may have come while the names loaded.
    if (this.run?.session !== session || session.stop.signal.aborted) return false;

    // One question at a time: a second one (never expected) cancels rather than stacks.
    if (this.pendingResolve) return false;
    const built = buildConfirmItems(items, names, this.deps.tools);
    const pending: PendingConfirmation = {
      id: this.nextId("c"),
      items: built,
      forced,
      needsExpand: previewHidesDetail(built),
      reviewable: built.every((i) => i.reviewable),
    };
    return new Promise<boolean>((resolve) => {
      this.pendingResolve = (accepted) => {
        this.pendingResolve = null;
        if (!accepted) this.markDeclined(session, toolsInRequest(items, this.deps.tools));
        resolve(accepted);
      };
      this.update({ pending });
    });
  }

  /**
   * The care plan review card (AI-20). It is built here from the server's own plan for the model's
   * period and filters, never from text the model wrote. It always asks, whatever the switch says.
   * Returns true only after `answerReview` approved a selection, or when no card could be built (the
   * save then reports why and saves nothing: it has no approval to act on).
   */
  private async reviewCarePlan(session: Session, item: ConfirmRequestItem): Promise<boolean> {
    const run = this.run;
    if (!run || run.session !== session) return false;
    run.approval = null;
    run.reviewError = null;
    const raw = item.arguments;
    const args = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const parsed =
      Object.keys(args).length === 0
        ? { success: true as const, data: undefined }
        : carePlanFiltersSchema.safeParse(args);
    if (!parsed.success) {
      run.reviewError = "planFiltersInvalid";
      return true;
    }
    const filters: CarePlanFilters | undefined = parsed.data;
    const built = await this.buildPlanSafely(session, filters);
    if (this.run !== run || session.stop.signal.aborted) return false;
    if (!built.ok) {
      run.reviewError = built.error;
      return true;
    }
    if (this.pendingResolve) return false;
    const pending: PendingConfirmation = {
      id: this.nextId("c"),
      items: [],
      forced: null,
      needsExpand: false,
      reviewable: true,
      review: {
        plan: built.data,
        filters,
        editable: true,
        rebuilt: false,
        keep: null,
        checking: false,
        error: null,
      },
    };
    return new Promise<boolean>((resolve) => {
      this.pendingResolve = (accepted) => {
        this.pendingResolve = null;
        if (!accepted) {
          this.markDeclined(
            session,
            this.deps.tools.filter((t) => t.ownReview === true),
          );
        }
        resolve(accepted);
      };
      this.update({ pending });
    });
  }

  private async buildPlanSafely(
    session: Session,
    filters: CarePlanFilters | undefined,
  ): Promise<ActionResult<CarePlanSuggestion>> {
    try {
      return await this.deps.buildPlan(session.gardenId, session.locale, filters);
    } catch {
      return { ok: false, error: "generic" };
    }
  }

  /**
   * Add was pressed on the review card with these proposal ids ticked (AI-20). The only way a care
   * plan save is approved. The plan is first built again: if the garden changed since the card was
   * drawn, the card is replaced by the rebuilt plan and NOTHING is saved. Otherwise the ids become
   * the approval the save reads. Ids that are not on the card, or none at all, are refused.
   */
  async answerReview(id: string, ids: readonly string[]): Promise<void> {
    const run = this.run;
    const pending = this.snapshot.pending;
    const session = run?.session;
    if (!run || !session || !pending || pending.id !== id || !this.pendingResolve) return;
    const review = pending.review;
    if (!review || !review.editable || review.checking) return;
    const wanted = new Set(ids);
    const onCard = new Set(review.plan.tasks.map((t) => t.proposalId));
    if (wanted.size === 0 || [...wanted].some((i) => !onCard.has(i))) return;
    const picked = review.plan.tasks.map((t) => t.proposalId).filter((i) => wanted.has(i));

    this.update({ pending: { ...pending, review: { ...review, checking: true, error: null } } });
    const fresh = await this.buildPlanSafely(session, review.filters);
    // Declined, stopped or replaced while the plan was being checked.
    const current = this.snapshot.pending;
    if (this.run !== run || current?.id !== id || !this.pendingResolve) return;
    if (!fresh.ok) {
      this.update({
        pending: { ...current, review: { ...review, checking: false, error: fresh.error } },
      });
      return;
    }
    if (fresh.data.planVersion !== review.plan.planVersion) {
      const still = new Set(fresh.data.tasks.map((t) => t.proposalId));
      this.update({
        pending: {
          ...current,
          id: this.nextId("c"),
          review: {
            ...review,
            plan: fresh.data,
            rebuilt: true,
            keep: picked.filter((i) => still.has(i)),
            checking: false,
            error: null,
          },
        },
      });
      return;
    }
    run.approval = { plan: review.plan, filters: review.filters, ids: picked };
    const resolve = this.pendingResolve;
    this.update({ pending: null });
    resolve(true);
  }

  /** A plan the model read: shown as a read-only list when the user cannot save it, or it is empty. */
  private offerPlan(
    run: Run | null,
    plan: CarePlanSuggestion,
    filters: CarePlanFilters | undefined,
    canEdit: boolean,
  ) {
    if (!run || (canEdit && plan.tasks.length > 0) || run.plans.length >= 3) return;
    run.plans.push({ plan, filters });
  }

  /** The user's answer from the card. Ignored unless it is for the question that is open now. */
  answer(id: string, accepted: boolean): void {
    if (this.snapshot.pending?.id !== id || !this.pendingResolve) return;
    // A review card is approved only through `answerReview`, which checks the plan and the ticks.
    if (accepted && this.snapshot.pending.review) return;
    const resolve = this.pendingResolve;
    this.update({ pending: null });
    resolve(accepted);
  }

  /** The window was closed with a card open: that counts as Decline, so the turn does not wait unseen. */
  declinePending(): boolean {
    const id = this.snapshot.pending?.id;
    if (!id) return false;
    this.answer(id, false);
    return true;
  }

  /** Cancels an open question (Stop, New chat, end of turn). */
  private settlePending(accepted: boolean) {
    const resolve = this.pendingResolve;
    this.pendingResolve = null;
    if (resolve) resolve(accepted);
  }

  private markDeclined(session: Session, tools: readonly AssistantToolSpec[]) {
    if (this.run?.session !== session || session.stop.signal.aborted) return;
    const names = new Set(tools.map((t) => t.name));
    const steps = this.snapshot.steps.map((s) =>
      s.status === "running" && names.has(s.tool) ? { ...s, status: "declined" as const } : s,
    );
    this.update({ steps });
  }

  private markToolOutcome(
    session: Session,
    tool: string,
    ok: boolean,
    error?: string,
    undo: { tool: string; target: UndoTarget; gardenId: string } | null = null,
  ) {
    if (this.run?.session !== session || session.stop.signal.aborted) return;
    const steps = [...this.snapshot.steps];
    const index = steps.findIndex((s) => s.tool === tool && s.status === "running");
    if (index < 0) return;
    steps[index] = {
      ...steps[index],
      status: ok ? "done" : "failed",
      ...(error ? { error } : {}),
      ...(undo ? { undo: "available" as const } : {}),
    };
    if (undo) this.undoTargets.set(steps[index].id, undo);
    this.update({ steps });
  }

  /** Trace events become steps. Only `website_*` tool calls are shown, by name only. */
  private onTrace(
    session: Session,
    event: { phase?: string; kind?: string; id?: string; tool?: string; status?: string },
  ) {
    if (this.run?.session !== session || session.stop.signal.aborted) return;
    if (event.kind !== "tool" || typeof event.tool !== "string") return;
    if (!event.tool.startsWith("website_") || !event.id) return;
    const tool = event.tool.slice("website_".length);
    if (event.phase === "start") {
      this.update({ steps: [...this.snapshot.steps, { id: event.id, tool, status: "running" }] });
    } else if (event.phase === "end") {
      const steps = this.snapshot.steps.map((s) =>
        s.id === event.id && s.status === "running"
          ? { ...s, status: (event.status === "error" ? "failed" : "done") as StepStatus }
          : s,
      );
      this.update({ steps });
    }
  }
}

/** Adds what a second save in the same turn did to what the first one did. */
function mergeSaved(a: SavedPlan | null, b: SavedPlan): SavedPlan {
  if (!a) return b;
  const today = a.today ?? b.today;
  return {
    ...(today ? { today } : {}),
    created: a.created + b.created,
    alreadyAdded: a.alreadyAdded + b.alreadyAdded,
    notSaved: a.notSaved + b.notSaved,
    rows: [...a.rows, ...b.rows],
  };
}

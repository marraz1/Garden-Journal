import type { AssistantGardenState } from "./garden-state";
import type { AiPrefs } from "./ai-storage";
import type { PlanReview } from "./care-review";
import { ASSISTANT_TOOLS, changesData, type AssistantToolSpec } from "./tools";

/**
 * Asking before a change (AI-14, #340; R2.8, R4.2, R4.3).
 *
 * The engine calls `onActionConfirm(items)` before it runs a tool that changes data; each item is
 * `{ action, arguments, ... }` taken from the validated call. Everything the user reads on the
 * confirmation card is built here from those structured arguments, never from what the model wrote
 * in its reply: the model can word its question however it likes, the card shows what will run.
 *
 * Pure: no React, no storage, no network. The controller supplies the switch, the registry and the
 * garden's names.
 */

/** One item of the engine's confirmation request. The runtime is untyped; this is what we read. */
export interface ConfirmRequestItem {
  action?: unknown;
  arguments?: unknown;
}

export type ConfirmEntity = "bed" | "plant" | "object" | "task";

/** One value on the card. `entity` is a name looked up in the garden; `unknown` is an id we could not find. */
export interface ConfirmValue {
  kind: "text" | "date" | "entity" | "unknown";
  /** Complete: never cut. The card previews it and shows all of it on request. */
  text: string;
}

export interface ConfirmField {
  /** The argument's key as in the tool's schema; the card maps it to a label. */
  key: string;
  values: ConfirmValue[];
}

export interface ConfirmItem {
  /** Registry name such as `create_task`; the card maps it to a sentence. */
  tool: string;
  fields: ConfirmField[];
  /** How many things a list argument holds (0 when the call has no list). */
  count: number;
  /**
   * False when the call is too large or too deep to show in full. The user can then only decline:
   * a change nobody could read is never run.
   */
  reviewable: boolean;
}

/** Why the card was drawn although the switch is off. */
export type ForcedReason = "batch" | "repeat";

export interface PendingConfirmation {
  id: string;
  items: ConfirmItem[];
  /** Set when the switch is off but this change asks anyway; the card says why. */
  forced: ForcedReason | null;
  /** The preview hides something (more lines, or a cut value): Confirm stays off until it is expanded. */
  needsExpand: boolean;
  /** Every item can be shown in full; false means only Decline works. */
  reviewable: boolean;
  /**
   * A care plan review (AI-20). When set, the app draws the plan with its own buttons instead of
   * the generic card, and only `answerReview` can approve it; `items` is empty.
   */
  review?: PlanReview;
}

/** Names the garden gives to ids; ids of another garden are simply absent. */
export type NameIndex = ReadonlyMap<string, string>;

const nameKey = (entity: ConfirmEntity, id: string) => `${entity}:${id}`;
const taskDueKey = (id: string) => `taskDue:${id}`;

/** Builds the name lookup from the `get_garden_state` result (the same data the model reads). */
export function namesFromGardenState(state: AssistantGardenState): NameIndex {
  const names = new Map<string, string>();
  for (const o of state.objects) {
    const label = o.name ?? o.plant;
    if (label) names.set(nameKey("object", o.id), label);
  }
  for (const b of state.beds) names.set(nameKey("bed", b.id), b.name);
  for (const p of state.plants) {
    const label = [p.name ?? p.nameEn, p.variety].filter(Boolean).join(" ");
    if (label) names.set(nameKey("plant", p.id), label);
  }
  for (const t of state.tasks) {
    names.set(nameKey("task", t.id), t.title);
    // Two open tasks can share a title; the card also shows the due date of the one named (AI-15).
    names.set(taskDueKey(t.id), t.dueDate);
  }
  return names;
}

/**
 * Argument keys that hold an id of a garden record end in the record's name and `Id` or `Ids`, in
 * any case: `bedId`, `targetBedId`, `parentTaskId`, `plantIds`. New tools follow this convention
 * (docs/assistant/README.md) so the card can show a name instead of an id.
 */
const ENTITY_KEY = /(bed|plant|object|task)ids?$/i;

function entityOf(key: string): ConfirmEntity | null {
  const m = ENTITY_KEY.exec(key);
  return m ? (m[1].toLowerCase() as ConfirmEntity) : null;
}

/** What the preview shows before the user asks for everything. */
export const PREVIEW = { values: 5, chars: 120 } as const;
/** Ceilings beyond which a call cannot be reviewed in full and only Decline works. */
export const REVIEW_LIMITS = { fields: 50, depth: 8, nodes: 3000, chars: 20_000 } as const;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One tidy line from model-controlled text. Removed: format characters (bidi controls, zero-width,
 * soft hyphen, BOM, tag characters: \p{Cf}) and lone surrogates. Replaced by a space: control
 * characters and line or paragraph separators. Nothing is cut here.
 */
export function tidy(text: string): string {
  return text
    .replace(/[\p{Cf}\p{Cs}]/gu, "")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** Cuts at a code point, never inside a character, and says so with an ellipsis. */
export function cutText(text: string, max: number): { text: string; cut: boolean } {
  const chars = Array.from(text);
  return chars.length <= max
    ? { text, cut: false }
    : { text: `${chars.slice(0, max - 1).join("")}…`, cut: true };
}

interface Budget {
  nodes: number;
  chars: number;
  ok: boolean;
}

/** A value of any shape as one complete line of plain text. Names replace ids at any depth. */
function render(key: string, value: unknown, names: NameIndex, depth: number, b: Budget): string {
  if (++b.nodes > REVIEW_LIMITS.nodes || depth > REVIEW_LIMITS.depth) {
    b.ok = false;
    return "…";
  }
  let out: string;
  if (typeof value === "string") {
    const entity = entityOf(key);
    out = (entity && names.get(nameKey(entity, value))) || value;
    out = tidy(out);
  } else if (typeof value === "number" || typeof value === "boolean") {
    out = String(value);
  } else if (value === null || value === undefined) {
    out = "null";
  } else if (Array.isArray(value)) {
    out = `[${value.map((v) => render(key, v, names, depth + 1, b)).join(", ")}]`;
  } else if (typeof value === "object") {
    const parts = Object.entries(value as Record<string, unknown>).map(
      ([k, v]) => `${tidy(k)}: ${render(k, v, names, depth + 1, b)}`,
    );
    out = `{${parts.join(", ")}}`;
  } else {
    out = tidy(String(value));
  }
  b.chars += out.length;
  if (b.chars > REVIEW_LIMITS.chars) b.ok = false;
  return out;
}

function topValue(key: string, value: unknown, names: NameIndex, b: Budget): ConfirmValue | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    if (tidy(value) === "") return null;
    const entity = entityOf(key);
    if (entity) {
      const name = names.get(nameKey(entity, value));
      if (name) return { kind: "entity", text: render(key, value, names, 0, b) };
      return { kind: "unknown", text: tidy(value) };
    }
    if (DATE_ONLY.test(value)) return { kind: "date", text: value };
  }
  return { kind: "text", text: render(key, value, names, 0, b) };
}

function fieldValues(key: string, value: unknown, names: NameIndex, b: Budget): ConfirmValue[] {
  const list = Array.isArray(value) ? value : [value];
  return list.flatMap((v) => {
    const one = topValue(key, v, names, b);
    return one ? [one] : [];
  });
}

function toolOf(action: unknown, tools: readonly AssistantToolSpec[]): AssistantToolSpec | null {
  if (typeof action !== "string") return null;
  const name = action.replace(/^website_/, "");
  return tools.find((t) => t.name === name) ?? null;
}

function argsOf(item: ConfirmRequestItem): Record<string, unknown> {
  const a = item.arguments;
  return a !== null && typeof a === "object" && !Array.isArray(a)
    ? (a as Record<string, unknown>)
    : {};
}

/** The size of the list the tool saves, as the card reports it. 0 when the tool has no list argument. */
function listSize(tool: AssistantToolSpec | null, args: Record<string, unknown>): number {
  const list = tool?.batchArg ? args[tool.batchArg] : undefined;
  return Array.isArray(list) ? list.length : 0;
}

/** True when this one request must ask even with the switch off: several things saved at once (R4.3). */
export function isBatchChange(
  items: readonly ConfirmRequestItem[],
  tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS,
): boolean {
  if (items.length >= 2) return true;
  return items.some((item) => {
    const tool = toolOf(item.action, tools);
    // A tool we do not know cannot be shown to be a single change: ask.
    if (!tool) return true;
    return tool.alwaysConfirm === true || listSize(tool, argsOf(item)) >= 2;
  });
}

/** How many changes a request makes (reads do not count). Used to count the changes of one user turn. */
export function changesIn(
  items: readonly ConfirmRequestItem[],
  tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS,
): number {
  return items.filter((item) => {
    const tool = toolOf(item.action, tools);
    return !tool || changesData(tool);
  }).length;
}

/**
 * Decides whether the user is asked. Reads never are. Changes are when the switch is on, and always
 * when they save several things: in one call (`isBatchChange`) or as separate calls in one user turn
 * (`earlierChanges` is how many changes this turn already asked about; from the second on, ask).
 * Without the second rule the model could split a batch into single calls and skip the card.
 */
export function confirmationDecision(
  items: readonly ConfirmRequestItem[],
  prefs: AiPrefs,
  tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS,
  earlierChanges = 0,
): { ask: boolean; forced: ForcedReason | null } {
  if (changesIn(items, tools) === 0) return { ask: false, forced: null };
  const reason: ForcedReason | null = isBatchChange(items, tools)
    ? "batch"
    : earlierChanges >= 1
      ? "repeat"
      : null;
  return {
    ask: prefs.askBeforeChange || reason !== null,
    forced: prefs.askBeforeChange ? null : reason,
  };
}

/** The card's content, built only from the call's structured arguments and the garden's names. */
export function buildConfirmItems(
  items: readonly ConfirmRequestItem[],
  names: NameIndex,
  tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS,
): ConfirmItem[] {
  return items.map((item) => {
    const tool = toolOf(item.action, tools);
    const args = argsOf(item);
    const budget: Budget = { nodes: 0, chars: 0, ok: true };
    const entries = Object.entries(args);
    const fields = entries
      .slice(0, REVIEW_LIMITS.fields)
      .flatMap(([key, value]) => {
        const field = { key: tidy(key), values: fieldValues(key, value, names, budget) };
        // Right after a `taskId` the task's own due date, so same-titled tasks look different.
        const due =
          typeof value === "string" && /taskid$/i.test(key)
            ? names.get(taskDueKey(value))
            : undefined;
        const extra = due
          ? [{ key: "taskDueDate", values: [{ kind: "date" as const, text: due }] }]
          : [];
        return [field, ...extra];
      })
      .filter((f) => f.values.length > 0);
    return {
      tool: tool?.name ?? "",
      fields,
      count: listSize(tool, args),
      reviewable: budget.ok && entries.length <= REVIEW_LIMITS.fields,
    };
  });
}

/** What the collapsed card shows of one field. `more` lines and `cut` values are hidden until expanded. */
export function previewField(field: ConfirmField): {
  values: ConfirmValue[];
  more: number;
  cut: boolean;
} {
  let cut = false;
  const values = field.values.slice(0, PREVIEW.values).map((v) => {
    const c = cutText(v.text, PREVIEW.chars);
    if (c.cut) cut = true;
    return c.cut ? { ...v, text: c.text } : v;
  });
  return { values, more: field.values.length - values.length, cut };
}

/** True when the collapsed card would hide something, so Confirm waits for "show all". */
export function previewHidesDetail(items: readonly ConfirmItem[]): boolean {
  return items.some((i) =>
    i.fields.some((f) => {
      const p = previewField(f);
      return p.more > 0 || p.cut;
    }),
  );
}

/** Registry tools named in a request (unknown ones are skipped). */
export function toolsInRequest(
  items: readonly ConfirmRequestItem[],
  tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS,
): AssistantToolSpec[] {
  return items.flatMap((i) => {
    const t = toolOf(i.action, tools);
    return t ? [t] : [];
  });
}

/**
 * True when the request has a tool that draws its own review card (AI-20). Such a call is reviewed
 * alone: a request that mixes it with other actions is refused, so one button never approves two things.
 */
export function hasOwnReview(
  items: readonly ConfirmRequestItem[],
  tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS,
): boolean {
  return toolsInRequest(items, tools).some((t) => t.ownReview === true);
}

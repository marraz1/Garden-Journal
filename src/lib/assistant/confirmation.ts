import type { AssistantGardenState } from "./garden-state";
import type { AiPrefs } from "./ai-storage";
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
}

export interface PendingConfirmation {
  id: string;
  items: ConfirmItem[];
  /** True when the switch is off but this change asks anyway (several tasks at once). */
  forced: boolean;
}

/** Names the garden gives to ids; ids of another garden are simply absent. */
export type NameIndex = ReadonlyMap<string, string>;

const nameKey = (entity: ConfirmEntity, id: string) => `${entity}:${id}`;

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
  for (const t of state.tasks) names.set(nameKey("task", t.id), t.title);
  return names;
}

const ENTITY_SUFFIX: Record<string, ConfirmEntity> = {
  bedId: "bed",
  plantId: "plant",
  objectId: "object",
  taskId: "task",
};

const MAX_TEXT = 200;
const MAX_VALUES = 30;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Control characters and line breaks collapse to a space; the card shows one tidy line. */
function tidy(text: string): string {
  const clean = text
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, " ")
    .trim();
  return clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT - 1)}…` : clean;
}

function scalar(key: string, value: unknown, names: NameIndex): ConfirmValue | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const entity = ENTITY_SUFFIX[key];
    if (entity) {
      const name = names.get(nameKey(entity, value));
      return name ? { kind: "entity", text: tidy(name) } : { kind: "unknown", text: tidy(value) };
    }
    if (DATE_ONLY.test(value)) return { kind: "date", text: value };
    const text = tidy(value);
    return text === "" ? null : { kind: "text", text };
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return { kind: "text", text: String(value) };
  }
  return null;
}

/** An object inside a list (one task of several) becomes one line: "title: Water, dueDate: 2026-05-02". */
function describeObject(record: Record<string, unknown>, names: NameIndex): ConfirmValue {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(record)) {
    const v = scalar(key, value, names);
    if (v) parts.push(`${key}: ${v.text}`);
  }
  return { kind: "text", text: tidy(parts.join(", ")) };
}

function fieldValues(key: string, value: unknown, names: NameIndex): ConfirmValue[] {
  if (Array.isArray(value)) {
    return value.slice(0, MAX_VALUES).flatMap((v) => {
      if (v !== null && typeof v === "object" && !Array.isArray(v)) {
        return [describeObject(v as Record<string, unknown>, names)];
      }
      const one = scalar(key, v, names);
      return one ? [one] : [];
    });
  }
  if (value !== null && typeof value === "object") {
    return [describeObject(value as Record<string, unknown>, names)];
  }
  const one = scalar(key, value, names);
  return one ? [one] : [];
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

/** True when this call must ask even with the switch off: several things saved at once (R4.3). */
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

/**
 * Decides whether the user is asked. Reads never are. Changes are when the switch is on, and always
 * when they save several things at once.
 */
export function confirmationDecision(
  items: readonly ConfirmRequestItem[],
  prefs: AiPrefs,
  tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS,
): { ask: boolean; forced: boolean } {
  const changing = items.some((item) => {
    const tool = toolOf(item.action, tools);
    return !tool || changesData(tool);
  });
  if (!changing) return { ask: false, forced: false };
  const forced = isBatchChange(items, tools);
  return { ask: prefs.askBeforeChange || forced, forced: forced && !prefs.askBeforeChange };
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
    const fields = Object.entries(args)
      .map(([key, value]) => ({ key, values: fieldValues(key, value, names) }))
      .filter((f) => f.values.length > 0);
    return { tool: tool?.name ?? "", fields, count: listSize(tool, args) };
  });
}

/** Registry names of the tools in a request (unknown ones are skipped). */
export function toolsInRequest(
  items: readonly ConfirmRequestItem[],
  tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS,
): AssistantToolSpec[] {
  return items.flatMap((i) => {
    const t = toolOf(i.action, tools);
    return t ? [t] : [];
  });
}

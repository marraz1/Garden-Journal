import type { ActionResult } from "@/lib/action-result";

/**
 * What the model reads after a tool ran (AI-10, R3.4 "done only after ok: true").
 *
 * The engine wraps every returned value in a receipt whose `status` is "succeeded" whenever the
 * handler returned at all, even when the server action answered `ok: false`. Left alone the model
 * would see "succeeded" next to a failure. So the handler's result is passed through unchanged
 * when it is `ok: true`, and an `ok: false` (or a call that threw, outcome unknown) gets an
 * explicit `saved: false` / `saved: "unknown"` and a sentence the model must follow. The wording
 * the model is told to rely on is pinned in instructions.ts.
 */
export type ModelToolResult =
  | { ok: true; data: unknown }
  | {
      ok: false;
      error: string;
      fieldErrors?: Record<string, string[]>;
      saved: false;
      note: string;
    }
  | { ok: false; error: "unknown"; saved: "unknown"; note: string };

const FAILED_NOTE =
  "This action failed. Nothing was saved. Do not tell the user it is done; say what went wrong in plain words.";
const UNKNOWN_NOTE =
  "The result of this action is unknown (the call did not complete). Do not tell the user it is done and do not repeat it; ask them to check the garden.";

export function toModelResult(result: ActionResult<unknown>): ModelToolResult {
  if (result.ok === true) return { ok: true, data: result.data };
  return {
    ok: false,
    error: result.error,
    ...(result.fieldErrors ? { fieldErrors: result.fieldErrors } : {}),
    saved: false,
    note: FAILED_NOTE,
  };
}

/** A handler that threw (network down, server error page): the change may or may not have happened. */
export function unknownOutcomeResult(): ModelToolResult {
  return { ok: false, error: "unknown", saved: "unknown", note: UNKNOWN_NOTE };
}

/** Anything that is not a well-formed `ok: true` is not a success. */
export function isSavedOk(result: unknown): boolean {
  return typeof result === "object" && result !== null && (result as { ok?: unknown }).ok === true;
}

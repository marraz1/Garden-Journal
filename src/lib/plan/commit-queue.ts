/**
 * Serialises persistence of optimistic edits per object (V2-20).
 *
 * A drag can finish while the previous save is still in flight; two concurrent
 * writes for one object could land out of order. Here there is at most ONE
 * request per key and one waiting slot, where a newer patch replaces an older
 * waiting one (every patch is absolute geometry, so the latest alone is
 * correct). A failure is reported once, and the waiting patch is dropped
 * because it was computed on top of the state that just failed.
 */
export type SaveResult = { ok: true } | { ok: false; error: string };

export interface CommitQueueHooks {
  /** Every request for `key` has finished successfully and nothing waits. */
  onSaved: (key: string) => void;
  /** A request failed; the caller reverts the optimistic state. */
  onFailed: (key: string, error: string) => void;
}

export function createCommitQueue<P>(
  send: (key: string, patch: P) => Promise<SaveResult>,
  hooks: CommitQueueHooks,
) {
  const inFlight = new Set<string>();
  const waiting = new Map<string, P>();

  async function run(key: string, patch: P): Promise<void> {
    inFlight.add(key);
    let result: SaveResult;
    try {
      result = await send(key, patch);
    } catch {
      result = { ok: false, error: "generic" };
    }
    inFlight.delete(key);
    if (!result.ok) {
      waiting.delete(key);
      hooks.onFailed(key, result.error);
      return;
    }
    const next = waiting.get(key);
    if (next !== undefined) {
      waiting.delete(key);
      await run(key, next);
      return;
    }
    hooks.onSaved(key);
  }

  return {
    enqueue(key: string, patch: P): void {
      if (inFlight.has(key)) {
        waiting.set(key, patch);
        return;
      }
      void run(key, patch);
    },
    isBusy: (key: string) => inFlight.has(key),
  };
}

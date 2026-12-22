import { describe, expect, it, vi } from "vitest";
import { createCommitQueue, type SaveResult } from "./commit-queue";

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(results: (() => Promise<SaveResult>)[]) {
  const sent: [string, number][] = [];
  const onSaved = vi.fn();
  const onFailed = vi.fn();
  let i = 0;
  const q = createCommitQueue<number>(
    async (k, p) => {
      sent.push([k, p]);
      return results[i++]();
    },
    { onSaved, onFailed },
  );
  return { q, sent, onSaved, onFailed };
}

describe("commit queue", () => {
  it("sends one request per key at a time and keeps only the newest waiting patch", async () => {
    let release!: () => void;
    const gate = new Promise<SaveResult>((r) => (release = () => r({ ok: true })));
    const { q, sent, onSaved } = setup([() => gate, async () => ({ ok: true })]);
    q.enqueue("a", 1);
    q.enqueue("a", 2);
    q.enqueue("a", 3);
    expect(sent).toEqual([["a", 1]]);
    expect(q.isBusy("a")).toBe(true);
    release();
    await tick();
    expect(sent).toEqual([
      ["a", 1],
      ["a", 3],
    ]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(q.isBusy("a")).toBe(false);
  });

  it("runs different keys independently", async () => {
    const { q, sent } = setup([async () => ({ ok: true }), async () => ({ ok: true })]);
    q.enqueue("a", 1);
    q.enqueue("b", 2);
    expect(sent).toHaveLength(2);
  });

  it("reports a failure once and drops the waiting patch", async () => {
    let fail!: () => void;
    const gate = new Promise<SaveResult>(
      (r) => (fail = () => r({ ok: false, error: "forbidden" })),
    );
    const { q, sent, onFailed, onSaved } = setup([() => gate]);
    q.enqueue("a", 1);
    q.enqueue("a", 2);
    fail();
    await tick();
    expect(sent).toHaveLength(1);
    expect(onFailed).toHaveBeenCalledWith("a", "forbidden");
    expect(onSaved).not.toHaveBeenCalled();
    expect(q.isBusy("a")).toBe(false);
  });

  it("treats a thrown request as a generic failure", async () => {
    const onFailed = vi.fn();
    const q = createCommitQueue<number>(
      async () => {
        throw new Error("network");
      },
      { onSaved: vi.fn(), onFailed },
    );
    q.enqueue("a", 1);
    await tick();
    expect(onFailed).toHaveBeenCalledWith("a", "generic");
  });
});

describe("QA: stale waiting patch after a failure", () => {
  it("does not resurrect the dropped patch on the next successful save", async () => {
    let fail!: () => void;
    const gate = new Promise<SaveResult>((r) => (fail = () => r({ ok: false, error: "x" })));
    const { q, sent } = setup([() => gate, async () => ({ ok: true }), async () => ({ ok: true })]);
    q.enqueue("a", 1);
    q.enqueue("a", 2); // waiting, computed on top of the failed state
    fail();
    await tick();
    q.enqueue("a", 3);
    await tick();
    expect(sent.map((s) => s[1])).toEqual([1, 3]);
  });
});

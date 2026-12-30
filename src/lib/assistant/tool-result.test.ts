import { describe, expect, it } from "vitest";
import { isSavedOk, toModelResult, unknownOutcomeResult } from "./tool-result";

describe("what the model reads after a tool ran (R3.4)", () => {
  it("passes an ok:true result through with its data", () => {
    expect(toModelResult({ ok: true, data: { id: "t1" } })).toEqual({
      ok: true,
      data: { id: "t1" },
    });
  });

  it("marks ok:false as not saved, with the error key and a do-not-claim-done note", () => {
    const result = toModelResult({
      ok: false,
      error: "forbidden",
      fieldErrors: { title: ["required"] },
    });
    expect(result).toMatchObject({
      ok: false,
      error: "forbidden",
      fieldErrors: { title: ["required"] },
      saved: false,
    });
    expect(result).toHaveProperty("note", expect.stringMatching(/Nothing was saved/));
    expect(result).toHaveProperty("note", expect.stringMatching(/Do not tell the user it is done/));
  });

  it("marks a call that threw as unknown, which is neither saved nor safe to repeat", () => {
    const result = unknownOutcomeResult();
    expect(result).toMatchObject({ ok: false, saved: "unknown" });
    expect(result).toHaveProperty("note", expect.stringMatching(/do not repeat it/));
  });

  it("counts only a well-formed ok:true as saved", () => {
    expect(isSavedOk({ ok: true, data: 1 })).toBe(true);
    for (const bad of [
      { ok: false },
      { ok: "true" },
      { status: "succeeded" },
      null,
      undefined,
      "ok",
    ]) {
      expect(isSavedOk(bad)).toBe(false);
    }
  });
});

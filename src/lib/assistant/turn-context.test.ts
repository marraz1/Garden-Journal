import { describe, expect, it } from "vitest";
import { roleInstruction, withTurnContext } from "./turn-context";
import { viewOnlyResult, toModelResult } from "./tool-result";

describe("turn context", () => {
  it("adds the view-only line for a viewer and for an unknown role, not for editors", () => {
    expect(roleInstruction("viewer")).toMatch(/can only view this garden/);
    expect(roleInstruction(null)).toMatch(/can only view this garden/);
    expect(roleInstruction("editor")).toBeNull();
    expect(roleInstruction("owner")).toBeNull();
  });

  it("puts the language line first and the user's words last", () => {
    const text = withTurnContext("lt", "viewer", "pridėk darbą");
    expect(text.startsWith("Answer in Lithuanian")).toBe(true);
    expect(text).toMatch(/can only view this garden/);
    expect(text.endsWith("\n\npridėk darbą")).toBe(true);
    expect(withTurnContext("en", "owner", "hi")).toBe(`${withTurnContext("en", "editor", "hi")}`);
  });
});

describe("view-only results", () => {
  it("is a failed, not-saved result with an errors key and a note to tell the user", () => {
    expect(viewOnlyResult()).toMatchObject({
      ok: false,
      error: "viewOnly",
      saved: false,
      note: expect.stringMatching(/can only view this garden/),
    });
  });

  it("the server's forbidden gets the same note; other errors keep the generic one", () => {
    expect(toModelResult({ ok: false, error: "forbidden" })).toMatchObject({
      note: expect.stringMatching(/can only view this garden/),
    });
    expect(toModelResult({ ok: false, error: "generic" })).not.toMatchObject({
      note: expect.stringMatching(/only view/),
    });
  });
});

describe("turn notes (AI-15)", () => {
  it("adds one-off notes between the language line and the message", () => {
    const text = withTurnContext("en", "editor", "hello", ["The user pressed Undo."]);
    expect(text).toMatch(/Answer in English[^]*\nThe user pressed Undo\.\n\nhello$/);
    expect(withTurnContext("en", "editor", "hello")).not.toMatch(/Undo/);
  });
});

import { describe, expect, it } from "vitest";
import { classifyHref, MAX_FORMATTED_LENGTH, parseReply } from "./safe-markdown";

describe("classifyHref", () => {
  it("accepts https and in-app paths", () => {
    expect(classifyHref("https://example.com/a")).toEqual({
      kind: "external",
      href: "https://example.com/a",
    });
    expect(classifyHref("/en/plan")).toEqual({ kind: "internal", href: "/en/plan" });
    expect(classifyHref("/")).toEqual({ kind: "internal", href: "/" });
  });
  it("rejects the rest", () => {
    for (const bad of [
      "https://exa mple.com",
      "http://a.b",
      "javascript:1",
      "//a.b",
      "/api/x",
      "data:,",
      "mailto:a@b.c",
    ]) {
      expect(classifyHref(bad)).toBeNull();
    }
  });
});

describe("parseReply robustness", () => {
  it("never throws and keeps unclosed markers as text", () => {
    for (const s of [
      "**",
      "*",
      "`",
      "```",
      "[",
      "[a](",
      "[a](b",
      "![",
      "![a](",
      "_",
      "__a",
      "\\",
      "<",
      "",
    ]) {
      expect(() => parseReply(s)).not.toThrow();
    }
    expect(parseReply("**open")).toEqual([
      { type: "paragraph", children: [{ type: "text", text: "**open" }] },
    ]);
  });

  it("does not italicise snake_case", () => {
    expect(parseReply("snake_case_name")[0]).toEqual({
      type: "paragraph",
      children: [{ type: "text", text: "snake_case_name" }],
    });
  });

  it("caps nesting instead of overflowing the stack", () => {
    const deep = "*a ".repeat(0) + "**".repeat(5000) + "x" + "**".repeat(5000);
    expect(() => parseReply(deep)).not.toThrow();
    const brackets = "[".repeat(10000) + "](https://a.b)";
    expect(() => parseReply(brackets)).not.toThrow();
  });

  it.each([
    ["unclosed bold", "**a ".repeat(60_000)],
    ["unclosed italic", "*a ".repeat(60_000)],
    ["unclosed links", "[a](b ".repeat(60_000)],
    ["open brackets", "[".repeat(200_000)],
    ["backticks", "`a".repeat(100_000)],
    ["many stars", "*".repeat(200_000)],
    ["long line", "x".repeat(2_000_000)],
    ["many items", "- a\n".repeat(100_000)],
    ["many urls", "https://a.b/ ".repeat(60_000)],
  ])("parses huge %s input quickly", (_name, input) => {
    const t = performance.now();
    parseReply(input);
    expect(performance.now() - t).toBeLessThan(1500);
  });

  it("shows text beyond the formatting limit as plain text", () => {
    const blocks = parseReply("a".repeat(MAX_FORMATTED_LENGTH) + "**b**");
    const last = blocks[blocks.length - 1];
    expect(last).toEqual({ type: "paragraph", children: [{ type: "text", text: "**b**" }] });
  });
});

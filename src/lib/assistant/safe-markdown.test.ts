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

describe("repeated-prefix performance (D1)", () => {
  const cap = MAX_FORMATTED_LENGTH;
  const rep = (unit: string) => unit.repeat(Math.ceil(cap / unit.length)).slice(0, cap);
  const units = [
    "https://",
    "http://",
    "[",
    "](",
    "**",
    "`",
    "[https://",
    "](https://",
    "**https://",
    "`https://",
    "![a](https://",
    "[a](https://x.y/",
    "_a ",
    "https://a.b/ ",
    "\\",
    "- ",
    "```\n",
    "[**`](",
  ];
  it.each(units.map((u) => [JSON.stringify(u), u]))(
    "%s repeated to the cap is fast",
    (_n, unit) => {
      const input = rep(unit);
      const t = performance.now();
      parseReply(input);
      expect(performance.now() - t).toBeLessThan(100);
    },
  );

  it("an over-long address is plain text", () => {
    const long = "https://" + "a".repeat(3000);
    expect(parseReply(long)).toEqual([
      { type: "paragraph", children: [{ type: "text", text: long }] },
    ]);
  });

  it("bidi and zero-width characters make an address unlinkable", () => {
    for (const ch of [
      "\u202a",
      "\u202b",
      "\u202c",
      "\u202d",
      "\u202e",
      "\u2066",
      "\u2067",
      "\u2068",
      "\u2069",
    ]) {
      expect(classifyHref(`https://example.com/a${ch}b`)).toBeNull();
      expect(classifyHref(`/path${ch}x`)).toBeNull();
    }
  });
});

describe("links the assistant tools return (AI-17)", () => {
  it("the paths of open_page are in-app links", () => {
    for (const href of [
      "/plan",
      "/en/plan",
      "/en/plan?add=tree",
      "/plan?add=bush",
      "/en/tasks",
      "/objects/abc123",
      "/en/objects/o%201",
      "/en/beds/b1",
    ]) {
      expect(classifyHref(href), href).toEqual({ kind: "internal", href });
    }
  });
});

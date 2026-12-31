import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// AI-24: source-level guards over every assistant component, so a later story cannot quietly bring
// back small text, a motion that ignores the user's setting, a focus ring that is missing, or copy
// that bypasses the catalogs. The checks read class strings and JSX; they are not a browser.

const files = readdirSync(__dirname)
  .filter((f) => /\.tsx$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => ({ name: f, source: readFileSync(join(__dirname, f), "utf8") }));

function parse(source: string) {
  return ts.createSourceFile("x.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
/** Every string (and template text) literal in the file: class lists live in these. */
function strings(source: string): string[] {
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteralLike(n)) out.push(n.text);
    else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n))
      out.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(parse(source));
  return out;
}
const classTokens = (s: string) => s.split(/\s+/).filter(Boolean);

describe("the scan sees the assistant", () => {
  it("covers the window, the conversation, the cards and the settings", () => {
    const names = files.map((f) => f.name);
    for (const n of [
      "assistant-window.tsx",
      "assistant-conversation.tsx",
      "confirmation-card.tsx",
      "care-plan-review.tsx",
      "assistant-settings.tsx",
      "assistant-setup.tsx",
      "assistant-notice.tsx",
      "assistant-hint.tsx",
      "chat-button.tsx",
      "message-text.tsx",
    ])
      expect(names).toContain(n);
  });
});

describe("text is at least 16px (AI-24)", () => {
  it("no assistant file uses a smaller text size", () => {
    const small = /^(?:[\w-]+:)*text-(?:xs|sm|\[\d*\.?\d+(?:px|rem|em)\])$/;
    const offenders = files.flatMap((f) =>
      strings(f.source).flatMap((s) =>
        classTokens(s)
          .filter((t) => small.test(t))
          .filter((t) => {
            const m = /text-\[(\d*\.?\d+)(px|rem|em)\]$/.exec(t);
            if (!m) return true; // text-xs / text-sm
            return Number(m[1]) * (m[2] === "px" ? 1 : 16) < 16;
          })
          .map((t) => `${f.name}: ${t}`),
      ),
    );
    expect(offenders).toEqual([]);
  });
});

describe("motion follows the user's setting (AI-24)", () => {
  it("every animation utility sits behind motion-safe:", () => {
    const offenders = files.flatMap((f) =>
      strings(f.source).flatMap((s) =>
        classTokens(s)
          .filter((t) => /(^|:)animate-(?!none)/.test(t) && !t.includes("motion-safe:"))
          .map((t) => `${f.name}: ${t}`),
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("every class list with a transition switches it off for reduced motion", () => {
    const offenders = files.flatMap((f) =>
      strings(f.source)
        .filter((s) => classTokens(s).some((t) => /^transition(-|$)/.test(t)))
        .filter((s) => !classTokens(s).includes("motion-reduce:transition-none"))
        .map((s) => `${f.name}: ${s.slice(0, 60)}`),
    );
    expect(offenders).toEqual([]);
  });

  it("nothing scrolls smoothly", () => {
    for (const f of files)
      expect(f.source, f.name).not.toMatch(/scroll-smooth|behavior:\s*"smooth"/);
  });
});

describe("keyboard focus is always visible (AI-24)", () => {
  // Elements that hide the browser outline must show their own ring in the same class list.
  // The two exceptions are named: the dialog surface (focused by script, never a tab stop the user
  // aims at) and the message box, whose form draws the ring with focus-within.
  const OUTLINE_EXCEPTIONS = ["shadow-2xl outline-none", "resize-none bg-transparent"];
  it("outline-none is paired with a focus ring", () => {
    const offenders = files.flatMap((f) =>
      strings(f.source)
        .filter((s) => classTokens(s).some((t) => /(^|:)outline-none$/.test(t)))
        .filter((s) => !OUTLINE_EXCEPTIONS.some((e) => s.includes(e)))
        .filter((s) => !/focus(-visible|-within)?:(ring|border-ring)/.test(s))
        .map((s) => `${f.name}: ${s.slice(0, 70)}`),
    );
    expect(offenders).toEqual([]);
  });

  it("the message form draws the ring for its borderless box", () => {
    const w = files.find((f) => f.name === "assistant-window.tsx")!.source;
    expect(w).toContain("focus-within:ring-2");
  });

  it("focus rings are solid, not half transparent", () => {
    for (const f of files) {
      const bad = strings(f.source).filter((s) => /focus(-visible)?:ring-ring\/\d+/.test(s));
      // Inputs also have a solid border-ring; a bare half-transparent ring is not enough on its own.
      expect(
        bad.filter((s) => !s.includes("focus-visible:border-ring")),
        f.name,
      ).toEqual([]);
    }
  });
});

describe("no copy outside the catalogs (AI-24)", () => {
  // The only literal attribute value allowed is a URL example, which is not a sentence.
  const ALLOWED_ATTR = new Set(["https://"]);
  it("JSX text and label attributes are never literal words", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const sf = parse(f.source);
      const visit = (n: ts.Node) => {
        if (ts.isJsxText(n) && /\p{L}/u.test(n.text))
          offenders.push(`${f.name}: text "${n.text.trim()}"`);
        if (ts.isJsxAttribute(n)) {
          const name = n.name.getText(sf);
          const init = n.initializer;
          if (
            ["aria-label", "title", "placeholder", "alt", "aria-description"].includes(name) &&
            init &&
            ts.isStringLiteral(init) &&
            !ALLOWED_ATTR.has(init.text)
          )
            offenders.push(`${f.name}: ${name}="${init.text}"`);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(offenders).toEqual([]);
  });
});

describe("the chat does not scroll sideways (AI-24)", () => {
  it("the log hides horizontal overflow and text wraps anywhere", () => {
    const conv = files.find((f) => f.name === "assistant-conversation.tsx")!.source;
    expect(conv).toContain("overflow-x-hidden");
    const msg = files.find((f) => f.name === "message-text.tsx")!.source;
    expect(msg).toContain("[overflow-wrap:anywhere]");
  });
  it("the floating window never exceeds the viewport width", () => {
    const w = files.find((f) => f.name === "assistant-window.tsx")!.source;
    expect(w).toContain("max-w-[calc(100vw-3rem)]");
    expect(w).toContain("max-w-full");
  });
});

describe("the shared Button inside the assistant (AI-24)", () => {
  const css = readFileSync(join(__dirname, "../../app/globals.css"), "utf8");
  it("gets a solid focus ring from an assistant-scoped rule, not a changed global Button", () => {
    expect(css).toMatch(
      /\[data-assistant-window\] \[data-slot="button"\]:focus-visible\s*\{[^}]*--tw-ring-color:\s*var\(--ring\)/,
    );
    const button = readFileSync(join(__dirname, "../ui/button.tsx"), "utf8");
    expect(button).toContain("focus-visible:ring-ring/50"); // the global Button is untouched
  });
  it("every file that renders the shared Button runs inside the marked window", () => {
    const users = files.filter((f) => /<Button\b/.test(f.source)).map((f) => f.name);
    // The window host's loading panel and the settings/setup screens all carry the attribute above them.
    expect(users.sort()).toEqual([
      "assistant-settings.tsx",
      "assistant-setup.tsx",
      "assistant-window-host.tsx",
    ]);
    const host = files.find((f) => f.name === "assistant-window-host.tsx")!.source;
    expect(host).toContain("ASSISTANT_WINDOW_ATTR");
  });
});

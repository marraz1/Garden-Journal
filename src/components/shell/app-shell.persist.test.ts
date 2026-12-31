import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * AI-17: following a link from a reply must keep the conversation. The chat state lives in
 * `AssistantProvider`, mounted by `AppShell` in the shared `(app)` layout, so a navigation between
 * app pages re-renders `children` and leaves the provider in place. This pins the three things that
 * would break it: the provider moves into a page, the shell is keyed by the URL, or the layout is
 * split per page.
 */
const read = (p: string) => readFileSync(p, "utf8");
const shell = read("src/components/shell/app-shell.tsx");
const layout = read("src/app/[locale]/(app)/layout.tsx");

describe("the assistant survives in-app navigation (AI-17)", () => {
  it("the provider wraps the page content in the shared app layout", () => {
    expect(layout).toMatch(/<AppShell[\s\S]*>\s*{children}\s*<\/AppShell>/);
    expect(shell).toMatch(/<AssistantProvider[^>]*>[\s\S]*{children}[\s\S]*<\/AssistantProvider>/);
    expect(shell).toMatch(/<AssistantWindowHost \/>/);
  });

  it("nothing in the shell or layout is keyed by the URL, which would remount the provider", () => {
    for (const src of [shell, layout]) {
      expect(src).not.toMatch(/key=\{[^}]*(pathname|searchParams|usePathname)/);
    }
  });

  it("no page renders its own provider", () => {
    const files = readdirSync("src/app", { recursive: true, encoding: "utf8" }).filter(
      (f) => /\.(tsx?|jsx?)$/.test(f) && !/\.test\./.test(f),
    );
    const offenders = files.filter((f) => read(join("src/app", f)).includes("AssistantProvider"));
    expect(offenders).toEqual([]);
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VEIL_DEFAULT_DARK, VEIL_DEFAULT_LIGHT, resolveVeilOpacity } from "./veil";

describe("resolveVeilOpacity", () => {
  it("is undefined without an explicit value (theme default comes from CSS)", () => {
    expect(resolveVeilOpacity(undefined)).toBeUndefined();
    expect(resolveVeilOpacity(Number.NaN)).toBeUndefined();
  });
  it("converts percent to 0..1 and clamps", () => {
    expect(resolveVeilOpacity(70)).toBe(0.7);
    expect(resolveVeilOpacity(0)).toBe(0);
    expect(resolveVeilOpacity(-5)).toBe(0);
    expect(resolveVeilOpacity(250)).toBe(1);
  });
  it("CSS defaults match the constants: :root 0.55, .dark 0.35", () => {
    const css = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
    const rootBlock = /:root\s*\{[\s\S]*?\n\}/.exec(css)![0];
    const darkBlock = /\n\.dark\s*\{[\s\S]*?\n\}/.exec(css)![0];
    expect(rootBlock).toContain(`--map-veil: ${VEIL_DEFAULT_LIGHT / 100};`);
    expect(darkBlock).toContain(`--map-veil: ${VEIL_DEFAULT_DARK / 100};`);
    expect(VEIL_DEFAULT_LIGHT).toBe(55);
    expect(VEIL_DEFAULT_DARK).toBe(35);
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveMapsConfig } from "./config";
import { resolveLayerStatus, resolveMapStatus } from "./status";
import { VEIL_DEFAULT_DARK, VEIL_DEFAULT_LIGHT, resolveVeilOpacity } from "./veil";

describe("resolveMapsConfig", () => {
  it("is null without a key (blank counts as missing)", () => {
    expect(resolveMapsConfig({})).toBeNull();
    expect(resolveMapsConfig({ apiKey: "   ", mapId: "x" })).toBeNull();
  });
  it("trims and keeps mapId optional", () => {
    expect(resolveMapsConfig({ apiKey: " k " })).toEqual({ apiKey: "k" });
    expect(resolveMapsConfig({ apiKey: "k", mapId: " m " })).toEqual({ apiKey: "k", mapId: "m" });
    expect(resolveMapsConfig({ apiKey: "k", mapId: "" })).toEqual({ apiKey: "k" });
  });
});

describe("resolveMapStatus", () => {
  const base = { hasKey: true, online: true };
  it("no key is unavailable whatever the loader says", () => {
    expect(resolveMapStatus({ ...base, hasKey: false, apiStatus: "LOADED" })).toEqual({
      status: "unavailable",
      reason: "no-key",
    });
  });
  it("loading while the script is pending", () => {
    expect(resolveMapStatus({ ...base, apiStatus: "NOT_LOADED" }).status).toBe("loading");
    expect(resolveMapStatus({ ...base, apiStatus: "LOADING" }).status).toBe("loading");
  });
  it("ready when loaded, even if the device later goes offline", () => {
    expect(resolveMapStatus({ ...base, apiStatus: "LOADED" })).toEqual({ status: "ready" });
    expect(resolveMapStatus({ hasKey: true, online: false, apiStatus: "LOADED" }).status).toBe(
      "ready",
    );
  });
  it("script failure, auth failure and offline-before-load are unavailable", () => {
    expect(resolveMapStatus({ ...base, apiStatus: "FAILED" }).reason).toBe("load-failed");
    expect(resolveMapStatus({ ...base, apiStatus: "AUTH_FAILURE" }).reason).toBe("auth-failed");
    expect(resolveMapStatus({ hasKey: true, online: false, apiStatus: "LOADING" })).toEqual({
      status: "unavailable",
      reason: "offline",
    });
  });
});

describe("resolveLayerStatus", () => {
  it("background off: unavailable but silent (no notice)", () => {
    const s = resolveLayerStatus({ showBackground: false, hasKey: true, scene: null });
    expect(s).toMatchObject({ status: "unavailable", reason: "disabled", showNotice: false });
  });
  it("missing key shows the notice", () => {
    const s = resolveLayerStatus({ showBackground: true, hasKey: false, scene: null });
    expect(s).toMatchObject({ status: "unavailable", reason: "no-key", showNotice: true });
  });
  it("is loading until the scene reports, then mirrors it", () => {
    expect(resolveLayerStatus({ showBackground: true, hasKey: true, scene: null })).toMatchObject({
      status: "loading",
      showNotice: false,
    });
    expect(
      resolveLayerStatus({
        showBackground: true,
        hasKey: true,
        scene: { status: "unavailable", reason: "auth-failed" },
      }),
    ).toMatchObject({ status: "unavailable", showNotice: true });
    expect(
      resolveLayerStatus({ showBackground: true, hasKey: true, scene: { status: "ready" } })
        .showNotice,
    ).toBe(false);
  });
});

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

describe("resolveMapStatus authFailed", () => {
  it("wins over a LOADED api", () => {
    expect(
      resolveMapStatus({ hasKey: true, online: true, apiStatus: "LOADED", authFailed: true }),
    ).toEqual({
      status: "unavailable",
      reason: "auth-failed",
    });
  });
});

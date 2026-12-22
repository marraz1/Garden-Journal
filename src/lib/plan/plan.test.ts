import { describe, expect, it } from "vitest";
import { CAMERA_FALLBACK_ZOOM } from "@/lib/maps/camera";
import { resolvePlanCamera } from "./camera";
import { mergePlanPrefs, parsePlanPrefs, planPrefsKey } from "./prefs";
import { resolveVeil } from "./veil";

describe("resolvePlanCamera (V1 vs V2 gardens)", () => {
  const ring = [
    [25.27, 54.68],
    [25.2714, 54.68],
    [25.2714, 54.6807],
    [25.27, 54.6807],
    [25.27, 54.68],
  ];

  it("V1 garden (boundary null) has no camera, so the old grid plan renders", () => {
    expect(resolvePlanCamera({ boundary: null, originLat: 54.7, originLng: 25.3 })).toBeNull();
  });

  it("V2 garden gets a camera from its boundary", () => {
    const cam = resolvePlanCamera({
      boundary: { type: "Polygon", coordinates: [ring] },
      originLat: 54.68,
      originLng: 25.27,
    });
    expect(cam?.center.lat).toBeCloseTo(54.68035, 4);
  });

  it("unusable boundary falls back to origin, then to null", () => {
    const empty = { type: "Polygon" as const, coordinates: [[]] };
    expect(resolvePlanCamera({ boundary: empty, originLat: 54.7, originLng: 25.3 })).toEqual({
      center: { lat: 54.7, lng: 25.3 },
      zoom: CAMERA_FALLBACK_ZOOM,
    });
    expect(resolvePlanCamera({ boundary: empty, originLat: null, originLng: null })).toBeNull();
  });
});

describe("plan prefs", () => {
  it("uses the documented localStorage key", () => {
    expect(planPrefsKey("g1")).toBe("gj:plan:g1");
  });

  it("parses valid values and clamps the veil", () => {
    expect(parsePlanPrefs('{"veil":40.4,"background":false}')).toEqual({
      veil: 40,
      background: false,
    });
    expect(parsePlanPrefs('{"veil":999}').veil).toBe(100);
    expect(parsePlanPrefs('{"veil":-5}').veil).toBe(0);
  });

  it.each([null, "", "not json", "[]", "null", '{"veil":"x","background":1}'])(
    "tolerates corrupt storage %j",
    (raw) => {
      expect(parsePlanPrefs(raw)).toEqual({});
    },
  );

  it("merges without dropping fields owned by other features", () => {
    const next = mergePlanPrefs('{"filters":["tree"],"veil":10}', { veil: 70 });
    expect(JSON.parse(next)).toEqual({ filters: ["tree"], veil: 70 });
    expect(JSON.parse(mergePlanPrefs("garbage", { background: false }))).toEqual({
      background: false,
    });
  });
});

describe("resolveVeil", () => {
  it("defaults to 55 light / 35 dark with no explicit override (CSS decides)", () => {
    expect(resolveVeil({ stored: undefined, garden: 55, dark: false })).toEqual({
      value: 55,
      explicit: undefined,
    });
    expect(resolveVeil({ stored: undefined, garden: 55, dark: true })).toEqual({
      value: 35,
      explicit: undefined,
    });
    expect(resolveVeil({ stored: undefined, garden: null, dark: true }).value).toBe(35);
  });

  it("a customised garden value applies in both themes", () => {
    expect(resolveVeil({ stored: undefined, garden: 70, dark: true })).toEqual({
      value: 70,
      explicit: 70,
    });
  });

  it("the user's own choice wins, including 0", () => {
    expect(resolveVeil({ stored: 0, garden: 70, dark: false })).toEqual({ value: 0, explicit: 0 });
  });

  it("clamps a bad garden value", () => {
    expect(resolveVeil({ stored: undefined, garden: 400, dark: false }).value).toBe(100);
  });
});

describe("showNames pref", () => {
  it("parses a boolean and ignores junk", () => {
    expect(parsePlanPrefs('{"showNames":true}').showNames).toBe(true);
    expect(parsePlanPrefs('{"showNames":"yes"}').showNames).toBeUndefined();
  });

  it("merges without losing other keys", () => {
    const next = JSON.parse(mergePlanPrefs('{"veil":30}', { showNames: true }));
    expect(next).toEqual({ veil: 30, showNames: true });
  });
});

describe("hintDismissed pref (R2.9)", () => {
  it("defaults to absent and only accepts a boolean", () => {
    expect(parsePlanPrefs(null).hintDismissed).toBeUndefined();
    expect(parsePlanPrefs('{"hintDismissed":"yes"}').hintDismissed).toBeUndefined();
    expect(parsePlanPrefs('{"hintDismissed":true}').hintDismissed).toBe(true);
  });

  it("merges without losing other stored preferences", () => {
    const next = mergePlanPrefs('{"veil":40,"showNames":true}', { hintDismissed: true });
    expect(parsePlanPrefs(next)).toEqual({ veil: 40, showNames: true, hintDismissed: true });
  });
});

import { describe, expect, it, vi } from "vitest";
import type { LngLat } from "@/lib/geo";
import {
  fetchPlaceLocation,
  initialWizardState,
  LITHUANIA_CENTER,
  parseAutocomplete,
  parsePlace,
  requestDeviceLocation,
  searchPlaces,
  wizardReducer,
} from "./locate";

const json = (body: unknown, ok = true) =>
  Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);

const pred = (id: string, text: string) => ({
  placePrediction: {
    placeId: id,
    text: { text },
    structuredFormat: { mainText: { text: "Main" }, secondaryText: { text: "Sec" } },
  },
});

describe("parseAutocomplete", () => {
  it("maps predictions and drops malformed ones", () => {
    const out = parseAutocomplete({
      suggestions: [pred("a", "A"), { queryPrediction: {} }, { placePrediction: { text: {} } }],
    });
    expect(out).toEqual([{ placeId: "a", text: "A", main: "Main", secondary: "Sec" }]);
  });
  it("caps the list and tolerates garbage", () => {
    const many = { suggestions: Array.from({ length: 9 }, (_, i) => pred(`p${i}`, `T${i}`)) };
    expect(parseAutocomplete(many)).toHaveLength(5);
    expect(parseAutocomplete(null)).toEqual([]);
    expect(parseAutocomplete({})).toEqual([]);
  });
});

describe("parsePlace", () => {
  it("reads location and address", () => {
    expect(
      parsePlace({ location: { latitude: 54.7, longitude: 25.3 }, formattedAddress: " X " }),
    ).toEqual({ location: { lat: 54.7, lng: 25.3 }, address: "X" });
  });
  it("rejects missing or out-of-range coordinates", () => {
    expect(parsePlace({})).toBeNull();
    expect(parsePlace({ location: { latitude: 120, longitude: 25 } })).toBeNull();
    expect(parsePlace({ location: { latitude: NaN, longitude: 25 } })).toBeNull();
  });
});

describe("searchPlaces", () => {
  const base = { apiKey: "k", sessionToken: "s" };
  it("skips the network for short queries", async () => {
    const f = vi.fn();
    expect(await searchPlaces({ ...base, query: "ab" }, f)).toEqual({ ok: true, suggestions: [] });
    expect(f).not.toHaveBeenCalled();
  });
  it("returns an empty list (not found) when Google finds nothing", async () => {
    const f = vi.fn(() => json({}));
    expect(await searchPlaces({ ...base, query: "zzzzzz" }, f)).toEqual({
      ok: true,
      suggestions: [],
    });
  });
  it("sends key, session token and region", async () => {
    const f = vi.fn<(u: string, i?: RequestInit) => Promise<Response>>(() =>
      json({ suggestions: [pred("a", "A")] }),
    );
    await searchPlaces({ ...base, query: "Sodu g.", languageCode: "lt" }, f);
    const [url, init] = f.mock.calls[0];
    expect(url).toContain("places:autocomplete");
    expect((init!.headers as Record<string, string>)["X-Goog-Api-Key"]).toBe("k");
    expect(JSON.parse(init!.body as string)).toMatchObject({
      input: "Sodu g.",
      sessionToken: "s",
      languageCode: "lt",
    });
  });
  it("reports unavailable on HTTP error and on network failure", async () => {
    expect(await searchPlaces({ ...base, query: "abcd" }, () => json({}, false))).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(
      await searchPlaces({ ...base, query: "abcd" }, () => Promise.reject(new TypeError("x"))),
    ).toEqual({ ok: false, error: "unavailable" });
  });
  it("rethrows aborts so a stale search cannot overwrite a newer one", async () => {
    const abort = () => Promise.reject(new DOMException("a", "AbortError"));
    await expect(searchPlaces({ ...base, query: "abcd" }, abort)).rejects.toThrow();
  });
});

describe("fetchPlaceLocation", () => {
  const input = { placeId: "a/b", apiKey: "k", sessionToken: "s" };
  it("resolves coordinates and encodes the id", async () => {
    const f = vi.fn<(u: string, i?: RequestInit) => Promise<Response>>(() =>
      json({ location: { latitude: 1, longitude: 2 }, formattedAddress: "Addr" }),
    );
    const res = await fetchPlaceLocation(input, f);
    expect(res).toEqual({ ok: true, place: { location: { lat: 1, lng: 2 }, address: "Addr" } });
    expect(f.mock.calls[0][0]).toContain("places/a%2Fb?sessionToken=s");
  });
  it("is unavailable on bad body, HTTP error, or throw", async () => {
    const bad = { ok: false, error: "unavailable" };
    expect(await fetchPlaceLocation(input, () => json({}))).toEqual(bad);
    expect(await fetchPlaceLocation(input, () => json({}, false))).toEqual(bad);
    expect(await fetchPlaceLocation(input, () => Promise.reject(new Error("x")))).toEqual(bad);
  });
});

describe("requestDeviceLocation", () => {
  it("resolves a fix", async () => {
    const geo = {
      getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) =>
        ok({ coords: { latitude: 54.6, longitude: 25.2 } }),
    };
    expect(await requestDeviceLocation(geo)).toEqual({
      ok: true,
      location: { lat: 54.6, lng: 25.2 },
    });
  });
  it("distinguishes denied from other failures", async () => {
    const fail = (code: number) => ({
      getCurrentPosition: (_o: unknown, err: (e: { code: number }) => void) => err({ code }),
    });
    expect(await requestDeviceLocation(fail(1))).toEqual({ ok: false, reason: "denied" });
    expect(await requestDeviceLocation(fail(3))).toEqual({ ok: false, reason: "unavailable" });
  });
  it("handles missing API, throwing API and bad coordinates", async () => {
    expect(await requestDeviceLocation(undefined)).toEqual({ ok: false, reason: "unavailable" });
    const boom = {
      getCurrentPosition: () => {
        throw new Error("blocked");
      },
    };
    expect(await requestDeviceLocation(boom)).toEqual({ ok: false, reason: "unavailable" });
    const bad = {
      getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) =>
        ok({ coords: { latitude: 999, longitude: 0 } }),
    };
    expect(await requestDeviceLocation(bad)).toEqual({ ok: false, reason: "unavailable" });
  });
});

const RING: [number, number][] = [
  [25.0, 54.0],
  [25.001, 54.0],
  [25.001, 54.001],
  [25.0, 54.001],
];

describe("wizardReducer", () => {
  it("starts on step 1a centred on Lithuania with no size/grid state", () => {
    expect(initialWizardState.step).toBe(1);
    expect(initialWizardState.part).toBe("locate");
    expect(initialWizardState.boundary).toBeNull();
    expect(initialWizardState.view.center).toEqual(LITHUANIA_CENTER);
    expect(Object.keys(initialWizardState).sort()).toEqual([
      "address",
      "boundary",
      "name",
      "part",
      "step",
      "view",
    ]);
  });
  it("walks locate -> boundary -> step 2 and back", () => {
    const b = wizardReducer(initialWizardState, { type: "next" });
    expect(b).toMatchObject({ step: 1, part: "boundary" });
    const s2 = wizardReducer(wizardReducer(b, { type: "boundary", ring: RING }), { type: "next" });
    expect(s2.step).toBe(2);
    expect(wizardReducer(s2, { type: "next" }).step).toBe(2);
    expect(wizardReducer(s2, { type: "back" })).toMatchObject({ step: 1, part: "boundary" });
    expect(wizardReducer(b, { type: "back" })).toMatchObject({ step: 1, part: "locate" });
    expect(wizardReducer(initialWizardState, { type: "back" })).toBe(initialWizardState);
  });
  it("will not leave the boundary step without a boundary", () => {
    const b = wizardReducer(initialWizardState, { type: "next" });
    expect(wizardReducer(b, { type: "next" }).step).toBe(1);
    const two = wizardReducer(b, { type: "boundary", ring: RING.slice(0, 2) });
    expect(wizardReducer(two, { type: "next" }).step).toBe(1);
  });
  it("will not leave the boundary step with a crossing or tiny boundary", () => {
    const b = wizardReducer(initialWizardState, { type: "next" });
    const bowtie: LngLat[] = [
      [25.0, 54.0],
      [25.001, 54.001],
      [25.001, 54.0],
      [25.0, 54.001],
    ];
    const crossing = wizardReducer(b, { type: "boundary", ring: bowtie });
    expect(wizardReducer(crossing, { type: "next" }).step).toBe(1);
    const tiny: LngLat[] = [
      [25.0, 54.0],
      [25.0000001, 54.0],
      [25.0000001, 54.0000001],
    ];
    const small = wizardReducer(b, { type: "boundary", ring: tiny });
    expect(wizardReducer(small, { type: "next" }).step).toBe(1);
    // Fixing the shape re-enables Next immediately.
    const fixed = wizardReducer(crossing, { type: "boundary", ring: RING });
    expect(wizardReducer(fixed, { type: "next" }).step).toBe(2);
  });
  it("ignores a ring above the server corner cap", () => {
    const b = wizardReducer(wizardReducer(initialWizardState, { type: "next" }), {
      type: "boundary",
      ring: RING,
    });
    const huge: LngLat[] = Array.from({ length: 201 }, (_, i) => [25 + i * 1e-5, 54]);
    expect(wizardReducer(b, { type: "boundary", ring: huge })).toBe(b);
  });
  it("keeps the boundary when going Back and forth", () => {
    let s = wizardReducer(wizardReducer(initialWizardState, { type: "next" }), {
      type: "boundary",
      ring: RING,
    });
    s = wizardReducer(wizardReducer(s, { type: "back" }), { type: "next" });
    expect(s.boundary).toBe(RING);
    s = wizardReducer(wizardReducer(s, { type: "next" }), { type: "back" });
    expect(s.boundary).toBe(RING);
  });
  it("keeps view and address across steps", () => {
    let s = wizardReducer(initialWizardState, {
      type: "view",
      view: { center: { lat: 1, lng: 2 }, zoom: 18 },
    });
    s = wizardReducer(s, { type: "address", address: "A" });
    s = wizardReducer(wizardReducer(s, { type: "next" }), { type: "back" });
    expect(s.view.zoom).toBe(18);
    expect(s.address).toBe("A");
  });
  it("keeps a typed name (and only a typed name) across Back and forth", () => {
    expect(initialWizardState.name).toBeNull();
    let s = wizardReducer(wizardReducer(initialWizardState, { type: "next" }), {
      type: "boundary",
      ring: RING,
    });
    s = wizardReducer(wizardReducer(s, { type: "next" }), { type: "name", name: "Mano" });
    s = wizardReducer(wizardReducer(s, { type: "back" }), { type: "next" });
    expect(s.name).toBe("Mano");
    expect(s.step).toBe(2);
  });
});

import { describe, expect, it } from "vitest";
import {
  BACKGROUND_CONTENT_TYPES,
  BACKGROUND_MAX_BYTES,
  PROGRESS_MAX_BYTES,
  decideUpload,
  isBackgroundPathAllowed,
  parseUploadPayload,
} from "./blob-upload";

const G = "11111111-1111-4111-8111-111111111111";
const G2 = "22222222-2222-4222-8222-222222222222";

describe("parseUploadPayload", () => {
  it("no longer accepts a bare garden id (legacy form removed)", () => {
    expect(parseUploadPayload(G)).toBeNull();
  });
  it("rejects a uuid with leading or trailing junk (anchors)", () => {
    for (const bad of [` x${G}`, `${G}x`, `x${G}`, `${G}\n`, `${G}/..`, `${G.slice(0, -1)}`]) {
      expect(parseUploadPayload(JSON.stringify({ kind: "progress", gardenId: bad }))).toBeNull();
      expect(parseUploadPayload(JSON.stringify({ kind: "background", gardenId: bad }))).toBeNull();
    }
    expect(parseUploadPayload(JSON.stringify({ kind: "progress", gardenId: `\n${G}` }))).toBeNull();
  });
  it("parses structured payloads", () => {
    expect(parseUploadPayload(JSON.stringify({ kind: "progress", gardenId: G }))).toEqual({
      kind: "progress",
      gardenId: G,
    });
    expect(parseUploadPayload('{"kind":"background"}')).toEqual({ kind: "background" });
    expect(parseUploadPayload(JSON.stringify({ kind: "background", gardenId: G }))).toEqual({
      kind: "background",
      gardenId: G,
    });
  });
  it("rejects junk", () => {
    for (const raw of [
      "",
      null,
      undefined,
      "{",
      "[]",
      '{"kind":"x"}',
      '{"kind":"progress"}',
      '{"kind":"background","gardenId":5}',
      '{"kind":"background","gardenId":""}',
      '{"kind":"background","gardenId":"g1"}',
      '{"kind":"progress","gardenId":"not-a-uuid"}',
      "g1",
      "../x",
    ]) {
      expect(parseUploadPayload(raw)).toBeNull();
    }
  });
  it("ignores an identity smuggled into the payload", () => {
    const p = parseUploadPayload('{"kind":"background","userId":"victim"}');
    expect(p).toEqual({ kind: "background" });
  });
});

describe("isBackgroundPathAllowed", () => {
  it("allows only the caller's own prefix", () => {
    expect(isBackgroundPathAllowed("backgrounds/u1/a.jpg", "u1")).toBe(true);
    expect(isBackgroundPathAllowed("backgrounds/u2/a.jpg", "u1")).toBe(false);
    expect(isBackgroundPathAllowed("backgrounds/u10/a.jpg", "u1")).toBe(false);
    expect(isBackgroundPathAllowed("gardens/u1/a.jpg", "u1")).toBe(false);
    expect(isBackgroundPathAllowed("a.jpg", "u1")).toBe(false);
    expect(isBackgroundPathAllowed("/backgrounds/u1/a.jpg", "u1")).toBe(false);
    expect(isBackgroundPathAllowed("backgrounds/u1/", "u1")).toBe(false);
  });
  it("rejects traversal and odd characters", () => {
    for (const p of [
      "backgrounds/u1/../u2/a.jpg",
      "backgrounds/u1/./a.jpg",
      "backgrounds/u1//a.jpg",
      "backgrounds/u1/a\\b.jpg",
      "backgrounds/u1/%2e%2e/a.jpg",
      "backgrounds/u1/a\n.jpg",
    ]) {
      expect(isBackgroundPathAllowed(p, "u1")).toBe(false);
    }
  });
  it("rejects an empty or slashed user id", () => {
    expect(isBackgroundPathAllowed("backgrounds//a.jpg", "")).toBe(false);
    expect(isBackgroundPathAllowed("backgrounds/u1/x/a.jpg", "u1/x")).toBe(false);
  });
});

describe("decideUpload", () => {
  it("keeps the progress policy unchanged", () => {
    const d = decideUpload({ kind: "progress", gardenId: G }, `gardens/${G}/x.jpg`, "u1");
    expect(d).toEqual({
      ok: true,
      policy: {
        allowedContentTypes: ["image/jpeg", "image/png", "image/webp", "image/heic"],
        maximumSizeInBytes: PROGRESS_MAX_BYTES,
        addRandomSuffix: true,
      },
    });
  });
  it("gives backgrounds a stricter policy (no HEIC, 4 MB, random suffix)", () => {
    const d = decideUpload({ kind: "background" }, "backgrounds/u1/x.jpg", "u1");
    expect(d.ok && d.policy.allowedContentTypes).toEqual(BACKGROUND_CONTENT_TYPES);
    expect(BACKGROUND_CONTENT_TYPES).not.toContain("image/heic");
    expect(d.ok && d.policy.maximumSizeInBytes).toBe(BACKGROUND_MAX_BYTES);
    expect(BACKGROUND_MAX_BYTES).toBeLessThan(PROGRESS_MAX_BYTES);
    expect(d.ok && d.policy.addRandomSuffix).toBe(true);
  });
  it("rejects a background with the wrong path or someone else's prefix", () => {
    for (const path of [`gardens/${G}/x.jpg`, "backgrounds/other/x.jpg", "x.jpg"]) {
      expect(decideUpload({ kind: "background" }, path, "u1")).toEqual({
        ok: false,
        reason: "badPath",
      });
    }
  });
  it("rejects a missing payload", () => {
    expect(decideUpload(null, "backgrounds/u1/x.jpg", "u1")).toEqual({
      ok: false,
      reason: "badPayload",
    });
  });
});

describe("decideUpload progress path scope", () => {
  const progress = { kind: "progress", gardenId: G } as const;
  it("accepts only the garden's own folder", () => {
    expect(decideUpload(progress, `gardens/${G}/a.jpg`, "u1").ok).toBe(true);
  });
  it("rejects backgrounds/<otherUser>, another garden and traversal", () => {
    for (const p of [
      "backgrounds/u2/x.jpg",
      `gardens/${G2}/x.jpg`,
      `gardens/${G}/../${G2}/x.jpg`,
      `gardens/${G}/%2e%2e/x.jpg`,
      `gardens/${G}/a\\b.jpg`,
      `gardens/${G}/a\n.jpg`,
      `gardens/${G}/`,
      `gardens/${G}x/a.jpg`,
    ]) {
      expect(decideUpload(progress, p, "u1")).toEqual({ ok: false, reason: "badPath" });
    }
  });
});

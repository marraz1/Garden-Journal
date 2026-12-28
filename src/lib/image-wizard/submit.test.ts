import { UploadQuotaError } from "@/lib/upload-errors";
import { describe, expect, it, vi } from "vitest";
// Local stand-ins: the real helpers pull in the auth/db graph.
const ok = <T>(data: T) => ({ ok: true as const, data });
const fail = (error: string, fieldErrors?: Record<string, string[]>) => ({
  ok: false as const,
  error,
  fieldErrors,
});
import { atOutline, run } from "./fixtures";
import { buildCreateInput, submitImageGarden, type SubmitDeps } from "./submit";

const review = () => run([{ type: "next" }], atOutline());

function deps(over: Partial<SubmitDeps> = {}): SubmitDeps & {
  upload: ReturnType<typeof vi.fn>;
  create: ReturnType<typeof vi.fn>;
  onUploaded: ReturnType<typeof vi.fn>;
} {
  return {
    upload: vi.fn(async () => ({
      url: "https://abc.public.blob.vercel-storage.com/backgrounds/u1/x.webp",
      pathname: "backgrounds/u1/x.webp",
      widthPx: 1000,
      heightPx: 800,
    })),
    create: vi.fn(async () => ok({ id: "g1" })),
    onUploaded: vi.fn(),
    ...over,
  } as never;
}

describe("create end to end without Google (AC1)", () => {
  it("uploads once, then creates with scale, outline and background", async () => {
    const d = deps();
    const r = await submitImageGarden(review(), "Home", "u1", d);
    expect(r).toEqual({ ok: true, id: "g1" });
    expect(d.upload).toHaveBeenCalledTimes(1);
    expect(d.upload.mock.calls[0][1]).toEqual({ userId: "u1" });
    expect(d.onUploaded).toHaveBeenCalledWith({
      url: "https://abc.public.blob.vercel-storage.com/backgrounds/u1/x.webp",
      pathname: "backgrounds/u1/x.webp",
    });
    const input = d.create.mock.calls[0][0];
    expect(input.name).toBe("Home");
    expect(input.address).toBeNull();
    expect(input.background).toMatchObject({ widthPx: 1000, heightPx: 800, mPerPx: 0.05 });
    expect(input.boundary.type).toBe("Polygon");
    expect(input.boundary.coordinates[0]).toHaveLength(4);
  });

  it("sends a trimmed address, or null", () => {
    const s = run([{ type: "address", address: "  Sodu g. 1 " }], review());
    expect(buildCreateInput(s, "n", { url: "u", pathname: "p" })?.address).toBe("Sodu g. 1");
  });

  it("does not upload twice when a retry follows a failed create", async () => {
    const d = deps({ create: vi.fn(async () => fail("generic")) as never });
    const first = await submitImageGarden(review(), "Home", "u1", d);
    expect(first).toEqual({ ok: false, error: "generic" });
    const retry = run([{ type: "uploaded", uploaded: { url: "u", pathname: "p" } }], review());
    await submitImageGarden(retry, "Home", "u1", d);
    expect(d.upload).toHaveBeenCalledTimes(1);
  });

  it("validates the name before uploading anything", async () => {
    const d = deps();
    expect(await submitImageGarden(review(), "   ", "u1", d)).toMatchObject({
      error: "required",
      field: "name",
    });
    expect(await submitImageGarden(review(), "x".repeat(81), "u1", d)).toMatchObject({
      error: "tooLong",
    });
    expect(d.upload).not.toHaveBeenCalled();
  });

  it("refuses an incomplete wizard without uploading", async () => {
    const d = deps();
    const r = await submitImageGarden(
      atOutline() && run([{ type: "ring", ring: null }], atOutline()),
      "Home",
      "u1",
      d,
    );
    expect(r).toEqual({ ok: false, error: "wizardIncomplete" });
    expect(d.upload).not.toHaveBeenCalled();
  });

  it("surfaces a quota refusal instead of the generic upload error", async () => {
    expect(
      await submitImageGarden(
        review(),
        "Home",
        "u1",
        deps({ upload: vi.fn().mockRejectedValue(new UploadQuotaError()) as never }),
      ),
    ).toEqual({ ok: false, error: "uploadQuotaExceeded" });
  });

  it("maps upload failure, thrown create and server errors", async () => {
    expect(
      await submitImageGarden(
        review(),
        "Home",
        "u1",
        deps({ upload: vi.fn().mockRejectedValue(new Error("x")) as never }),
      ),
    ).toEqual({ ok: false, error: "uploadFailed" });
    expect(
      await submitImageGarden(
        review(),
        "Home",
        "u1",
        deps({ create: vi.fn().mockRejectedValue(new Error("x")) as never }),
      ),
    ).toEqual({ ok: false, error: "generic" });
    for (const key of [
      "ringOutsideImage",
      "backgroundUrlInvalid",
      "backgroundScaleInvalid",
      "boundaryTooLarge",
    ]) {
      expect(
        await submitImageGarden(
          review(),
          "Home",
          "u1",
          deps({ create: vi.fn(async () => fail(key)) as never }),
        ),
      ).toEqual({ ok: false, error: key });
    }
    expect(
      await submitImageGarden(
        review(),
        "Home",
        "u1",
        deps({ create: vi.fn(async () => fail("required", { name: ["tooLong"] })) as never }),
      ),
    ).toEqual({ ok: false, error: "tooLong", field: "name" });
  });

  it("maps a server address error to the address field (D-4)", async () => {
    for (const [code, want] of [
      ["tooLong", "tooLong"],
      ["required", "required"],
    ]) {
      const d = deps({
        create: vi.fn(async () => fail("required", { address: [code] })) as never,
      });
      expect(await submitImageGarden(review(), "Home", "u1", d)).toEqual({
        ok: false,
        error: want,
        field: "address",
      });
    }
  });
});

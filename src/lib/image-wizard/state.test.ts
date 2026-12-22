import { describe, expect, it } from "vitest";
import { atOutline, fakeImage, run } from "./fixtures";
import { initialImageWizardState, outlineOf, scaleOf } from "./state";
import { lineLengthPx, parseMetres, resolveScale, withLineLengthPx } from "./scale";

const size = { widthPx: 1000, heightPx: 800 };

describe("scale modes (AC2)", () => {
  it("stores the same mpp for a 500 px line of 25 m and a 50 m wide 1000 px picture", () => {
    const line = resolveScale({
      mode: "line",
      size,
      line: { a: [100, 200], b: [600, 200] },
      lengthText: "25",
      widthText: "",
    });
    const width = resolveScale({
      mode: "width",
      size,
      line: null,
      lengthText: "",
      widthText: "50",
    });
    expect(line.ok && width.ok).toBe(true);
    if (line.ok && width.ok) {
      expect(line.frame.mpp).toBe(0.05);
      expect(width.frame.mpp).toBe(line.frame.mpp);
      expect(width.frame.heightM).toBeCloseTo(line.frame.heightM, 9);
    }
  });

  it("a diagonal line gives the same mpp (3-4-5)", () => {
    const r = resolveScale({
      mode: "line",
      size,
      line: { a: [0, 0], b: [300, 400] },
      lengthText: "25",
      widthText: "",
    });
    expect(r.ok && r.frame.mpp).toBe(0.05);
  });

  it("accepts a decimal comma and rejects junk", () => {
    expect(parseMetres("12,5")).toBe(12.5);
    expect(parseMetres(" 12.5 ")).toBe(12.5);
    for (const bad of ["", "abc", "1e3", "-4", "1,000.5", "12 m"]) {
      expect(Number.isNaN(parseMetres(bad))).toBe(true);
    }
  });

  it("reports the server's error codes, and empty input quietly", () => {
    const base = { mode: "line" as const, size, line: { a: [0, 0], b: [500, 0] } as never };
    expect(resolveScale({ ...base, lengthText: "", widthText: "" })).toMatchObject({
      ok: false,
      error: "lengthInvalid",
      empty: true,
    });
    expect(resolveScale({ ...base, lengthText: "x", widthText: "" })).toMatchObject({
      error: "lengthInvalid",
      empty: false,
    });
    expect(
      resolveScale({ ...base, line: { a: [0, 0], b: [5, 0] }, lengthText: "5", widthText: "" }),
    ).toMatchObject({ error: "referenceTooShort" });
    expect(
      resolveScale({ mode: "width", size, line: null, lengthText: "", widthText: "0,5" }),
    ).toMatchObject({ error: "widthInvalid" });
    // 1000 px at 6 m/px = 6000 m wide frame, above the 5 km cap.
    expect(
      resolveScale({ mode: "width", size, line: null, lengthText: "", widthText: "6000" }),
    ).toMatchObject({ error: "widthInvalid" });
    expect(
      resolveScale({
        mode: "line",
        size: { widthPx: 6000, heightPx: 64 },
        line: { a: [0, 0], b: [100, 0] },
        lengthText: "100",
        widthText: "",
      }),
    ).toMatchObject({ error: "scaleOutOfRange" });
  });

  it("typed pixel length keeps start and direction, refuses to leave the picture", () => {
    const line = { a: [100, 200] as const, b: [300, 200] as const };
    expect(withLineLengthPx(line, 400, size)).toEqual({ a: [100, 200], b: [500, 200] });
    expect(withLineLengthPx(line, 2000, size)).toBeNull();
    expect(withLineLengthPx(line, Number.NaN, size)).toBeNull();
  });
});

describe("wizard flow", () => {
  it("cannot leave a step before it is valid", () => {
    expect(run([{ type: "next" }]).step).toBe("image");
    const s = run([{ type: "image", image: fakeImage() }, { type: "next" }]);
    expect(s.step).toBe("scale");
    expect(run([{ type: "next" }], s).step).toBe("scale"); // no length yet
  });

  it("seeds a valid outline when entering the outline step", () => {
    const s = atOutline();
    expect(s.step).toBe("outline");
    expect(s.ringPx).toHaveLength(4);
    expect(outlineOf(s)?.status).toBe("ok");
  });

  it("back and forward keep the image, the scale inputs and the outline (AC4)", () => {
    let s = atOutline();
    const ring = s.ringPx;
    const image = s.image;
    s = run([{ type: "back" }, { type: "back" }], s);
    expect(s.step).toBe("image");
    expect(s.image).toBe(image);
    s = run([{ type: "next" }], s);
    expect(s).toMatchObject({ step: "scale", lengthText: "25", mode: "line" });
    expect(s.line).toEqual({ a: [100, 200], b: [600, 200] });
    s = run(
      [
        { type: "mode", mode: "width" },
        { type: "width", text: "50" },
        { type: "mode", mode: "line" },
      ],
      s,
    );
    expect(s.widthText).toBe("50");
    s = run([{ type: "next" }, { type: "next" }], s);
    expect(s.step).toBe("review");
    expect(s.ringPx).toBe(ring);
    expect(scaleOf(s)?.ok).toBe(true);
    expect(run([{ type: "back" }], s).step).toBe("outline");
    expect(run([{ type: "next" }], s).step).toBe("review"); // review is last
  });

  it("changing the scale keeps the outline on the same picture pixels", () => {
    let s = atOutline();
    const ring = s.ringPx;
    s = run([{ type: "back" }, { type: "length", text: "50" }, { type: "next" }], s);
    expect(s.step).toBe("outline");
    expect(s.ringPx).toBe(ring);
    expect(outlineOf(s)?.status).toBe("ok");
  });

  it("a new picture resets what was measured on the old one", () => {
    let s = atOutline();
    s = run([{ type: "uploaded", uploaded: { url: "u", pathname: "p" } }], s);
    s = run([{ type: "image", image: fakeImage(500, 500) }], s);
    expect(s).toMatchObject({ ringPx: null, uploaded: null });
    expect(s.line).toEqual({ a: [125, 250], b: [375, 250] });
  });

  it("blocks the outline step when the outline is invalid or outside the picture", () => {
    const s = atOutline();
    const bowtie = run(
      [
        {
          type: "ring",
          ring: [
            [100, 100],
            [400, 400],
            [400, 100],
            [100, 400],
          ],
        },
      ],
      s,
    );
    expect(outlineOf(bowtie)).toMatchObject({ status: "error", error: "boundaryInvalid" });
    expect(run([{ type: "next" }], bowtie).step).toBe("outline");
    expect(initialImageWizardState.step).toBe("image");
  });
});

describe("review fixes", () => {
  it("a new picture resets scale mode and typed texts, keeps name and address (D-2)", () => {
    let s = run([
      { type: "image", image: fakeImage() },
      { type: "mode", mode: "width" },
      { type: "width", text: "50" },
      { type: "length", text: "25" },
      { type: "name", name: "Home" },
      { type: "address", address: "Sodu g. 1" },
    ]);
    s = run([{ type: "image", image: fakeImage(500, 500) }], s);
    expect(s).toMatchObject({
      mode: "line",
      lengthText: "",
      widthText: "",
      name: "Home",
      address: "Sodu g. 1",
    });
    expect(scaleOf(s)).toMatchObject({ ok: false, empty: true });
  });

  it("lineLengthPx uses both axes", () => {
    expect(lineLengthPx({ a: [0, 0], b: [3, 4] })).toBe(5);
    expect(lineLengthPx({ a: [10, 10], b: [10, 40] })).toBe(30);
  });

  it("width mode with empty text is quietly pending", () => {
    expect(
      resolveScale({ mode: "width", size, line: null, lengthText: "", widthText: "  " }),
    ).toMatchObject({ ok: false, error: "widthInvalid", empty: true });
  });

  it("client and server agree on the scale (property: line across the width == width mode)", () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let i = 0; i < 500; i++) {
      const w = Math.round(64 + rnd() * 5936);
      const h = Math.round(64 + rnd() * 5936);
      const sz = { widthPx: w, heightPx: h };
      const real = 1 + rnd() * 4999;
      const a = resolveScale({
        mode: "line",
        size: sz,
        line: { a: [0, h / 2], b: [w, h / 2] },
        lengthText: String(real),
        widthText: "",
      });
      const b = resolveScale({
        mode: "width",
        size: sz,
        line: null,
        lengthText: "",
        widthText: String(real),
      });
      expect(a.ok).toBe(b.ok);
      if (a.ok && b.ok) expect(a.frame.mpp).toBe(b.frame.mpp);
    }
  });
});

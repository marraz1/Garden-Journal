import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { objectKind } from "@/db/schema";
import lt from "../../messages/lt.json";
import en from "../../messages/en.json";
import {
  MORE_OBJECT_KINDS,
  OBJECT_CATALOG,
  OBJECT_KINDS,
  PRIMARY_OBJECT_KINDS,
  USER_CREATABLE_KINDS,
  validateObjectInput,
} from "./garden-objects";
import { geometrySchema, type GeometryType } from "./validation";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

/** Body of a top-level `selector { ... }` block (the file has no nested braces there). */
function block(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  return css.slice(start, css.indexOf("\n}", start));
}
const rootBlock = block(":root");
const darkBlock = block(".dark");

function oklchVar(blockText: string, name: string): [number, number, number] {
  const m = blockText.match(new RegExp(`--${name}:\\s*oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`));
  if (!m) throw new Error(`--${name} missing`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** oklch -> linear sRGB (gamut-clipped) -> WCAG relative luminance. */
function luminance([L, C, h]: [number, number, number]): number {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => Math.min(1, Math.max(0, c)));
  const toSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, bl] = lin.map((c) => toLin(toSrgb(c)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function flatKeys(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object") return [prefix];
  return Object.entries(obj).flatMap(([k, v]) => flatKeys(v, prefix ? `${prefix}.${k}` : k));
}

const point = { type: "point", x: 1, y: 2, r: 1.5 };
const rect = { type: "rect", x: 0, y: 0, w: 2, h: 1, rot: 30 };
const polygon = {
  type: "polygon",
  points: [
    [0, 0],
    [4, 0],
    [4, 3],
  ],
};
const multipolygon = {
  type: "multipolygon",
  polygons: [
    {
      outer: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
      holes: [
        [
          [2, 2],
          [4, 2],
          [4, 4],
          [2, 4],
          [2, 2],
        ],
      ],
    },
  ],
};
const line = {
  type: "line",
  points: [
    [0, 0],
    [5, 0],
  ],
  width: 1,
};

describe("catalog", () => {
  it("has exactly one entry per DB enum value", () => {
    expect([...OBJECT_KINDS].sort()).toEqual([...objectKind.enumValues].sort());
  });

  it("groups match the requirements table", () => {
    expect(PRIMARY_OBJECT_KINDS).toEqual([
      "bed",
      "tree",
      "bush",
      "greenhouse",
      "building",
      "other",
    ]);
    expect([...MORE_OBJECT_KINDS].sort()).toEqual(["hedge", "patch", "path", "plant", "water"]);
    expect(USER_CREATABLE_KINDS).not.toContain("lawn");
    expect(OBJECT_CATALOG.lawn.marking).toBe("auto");
  });

  it.each(OBJECT_KINDS)("%s has icon, CSS variables in :root and .dark, and both names", (kind) => {
    expect(OBJECT_CATALOG[kind].icon).toBeDefined();
    expect(OBJECT_CATALOG[kind].colorVar).toBe(`var(--object-${kind})`);
    const decl = new RegExp(`--object-${kind}:\\s*oklch\\(`);
    expect(rootBlock).toMatch(decl);
    expect(darkBlock).toMatch(decl);
    expect(css).toContain(`--color-object-${kind}: var(--object-${kind})`);
    expect(lt.objectKinds[kind]).toBeTruthy();
    expect(en.objectKinds[kind]).toBeTruthy();
  });

  it("uses a distinct icon for every kind", () => {
    const icons = OBJECT_KINDS.map((k) => OBJECT_CATALOG[k].icon);
    expect(new Set(icons).size).toBe(OBJECT_KINDS.length);
  });

  it.each([
    ["light", rootBlock],
    ["dark", darkBlock],
  ])("every object colour clears 3:1 against background and card (%s)", (_theme, blk) => {
    const bgs = [luminance(oklchVar(blk, "background")), luminance(oklchVar(blk, "card"))];
    for (const kind of OBJECT_KINDS) {
      const y = luminance(oklchVar(blk, `object-${kind}`));
      for (const bg of bgs) {
        expect(contrast(y, bg), `${_theme} ${kind}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("keeps the whole lt and en catalogs key-for-key identical", () => {
    expect(flatKeys(lt).sort()).toEqual(flatKeys(en).sort());
    expect(Object.keys(lt.objectKinds).sort()).toEqual([...objectKind.enumValues].sort());
    expect(Object.keys(lt.errors)).toContain("objectInvalid");
  });

  it("leaves the family colours untouched", () => {
    expect(rootBlock).toContain("--family-leafy: oklch(0.62 0.11 145);");
    expect(darkBlock).toContain("--family-other: oklch(0.7 0.02 110);");
  });
});

describe("geometrySchema", () => {
  it("never lets a __proto__ payload through or pollute prototypes", () => {
    const evil = JSON.parse('{"type":"point","x":0,"y":0,"__proto__":{"admin":true}}');
    const r = geometrySchema.safeParse(evil);
    if (r.success) {
      expect(Object.hasOwn(r.data, "__proto__")).toBe(false);
      expect((r.data as Record<string, unknown>).admin).toBeUndefined();
    }
    expect(({} as Record<string, unknown>).admin).toBeUndefined();
    const attrs = JSON.parse('{"__proto__":{"admin":true}}');
    const a = validateObjectInput("tree", point, attrs);
    if (a.success) expect((a.data.attributes as Record<string, unknown>).admin).toBeUndefined();
  });

  it("accepts boundary values", () => {
    expect(geometrySchema.safeParse({ type: "point", x: 10000, y: -10000 }).success).toBe(true);
    expect(geometrySchema.safeParse({ ...rect, rot: 360 }).success).toBe(true);
    expect(geometrySchema.safeParse({ ...rect, rot: -360 }).success).toBe(true);
    expect(geometrySchema.safeParse({ ...rect, w: 0.01, h: 0.01 }).success).toBe(true);
    // Winding order must not matter for the area check.
    const cw = {
      type: "polygon",
      points: [
        [0, 0],
        [0, 3],
        [4, 0],
      ],
    };
    expect(geometrySchema.safeParse(cw).success).toBe(true);
  });

  it("accepts each geometry type", () => {
    for (const g of [
      point,
      rect,
      polygon,
      line,
      multipolygon,
      { type: "point", x: 0, y: 0 },
      {
        type: "line",
        points: [
          [0, 0],
          [1, 1],
        ],
      },
    ]) {
      expect(geometrySchema.safeParse(g).success).toBe(true);
    }
  });

  it.each([
    ["unknown type", { type: "circle", x: 0, y: 0 }],
    ["NaN coordinate", { type: "point", x: Number.NaN, y: 0 }],
    ["Infinity", { type: "point", x: Infinity, y: 0 }],
    ["string coordinate", { type: "point", x: "1", y: 0 }],
    ["absurd coordinate", { type: "point", x: 1e9, y: 0 }],
    ["zero radius", { type: "point", x: 0, y: 0, r: 0 }],
    ["rect without rot", { type: "rect", x: 0, y: 0, w: 1, h: 1 }],
    ["rect zero width", { ...rect, w: 0 }],
    ["rect negative height", { ...rect, h: -1 }],
    [
      "polygon with 2 points",
      {
        type: "polygon",
        points: [
          [0, 0],
          [1, 1],
        ],
      },
    ],
    ["polygon with bad point", { type: "polygon", points: [[0, 0], [1, 1], [1]] }],
    ["line with 1 point", { type: "line", points: [[0, 0]] }],
    ["line zero width", { ...line, width: 0 }],
    ["too many points", { type: "polygon", points: Array.from({ length: 501 }, () => [0, 0]) }],
    ["null", null],
    ["rect with stray r", { ...rect, r: 1 }],
    ["polygon with stray width", { ...polygon, width: 1 }],
    ["point with extra key", { ...point, extra: true }],
    ["rect 1e-300 side", { ...rect, w: 1e-300 }],
    ["rect side under 1 cm", { ...rect, h: 0.009 }],
    ["point radius 1e-300", { type: "point", x: 0, y: 0, r: 1e-300 }],
    ["line width 1e-300", { ...line, width: 1e-300 }],
    [
      "identical-point polygon",
      {
        type: "polygon",
        points: [
          [1, 1],
          [1, 1],
          [1, 1],
        ],
      },
    ],
    [
      "collinear polygon",
      {
        type: "polygon",
        points: [
          [0, 0],
          [1, 1],
          [2, 2],
        ],
      },
    ],
    [
      "tiny-area polygon",
      {
        type: "polygon",
        points: [
          [0, 0],
          [0.1, 0],
          [0, 0.05],
        ],
      },
    ],
    [
      "zero-length line",
      {
        type: "line",
        points: [
          [2, 2],
          [2, 2],
        ],
      },
    ],
    ["coordinate over limit", { type: "point", x: 10000.01, y: 0 }],
    ["coordinate under limit", { type: "point", x: 0, y: -10000.01 }],
    ["rot 361", { ...rect, rot: 361 }],
    ["rot -361", { ...rect, rot: -361 }],
  ])("rejects %s", (_name, g) => {
    expect(geometrySchema.safeParse(g).success).toBe(false);
  });
});

describe("multipolygon geometry", () => {
  it.each([
    ["no polygons", { type: "multipolygon", polygons: [] }],
    [
      "open-ring too short",
      {
        type: "multipolygon",
        polygons: [
          {
            outer: [
              [0, 0],
              [1, 0],
              [1, 1],
            ],
            holes: [],
          },
        ],
      },
    ],
    [
      "missing holes",
      { type: "multipolygon", polygons: [{ outer: multipolygon.polygons[0].outer }] },
    ],
    ["stray key", { ...multipolygon, extra: 1 }],
    [
      "NaN coordinate",
      {
        type: "multipolygon",
        polygons: [
          {
            outer: [
              [0, 0],
              [1, 0],
              [Number.NaN, 1],
              [0, 0],
            ],
            holes: [],
          },
        ],
      },
    ],
  ])("rejects %s", (_n, g) => {
    expect(geometrySchema.safeParse(g).success).toBe(false);
  });
});

describe("validateObjectInput", () => {
  it("accepts geometry matching the kind", () => {
    expect(validateObjectInput("tree", point).success).toBe(true);
    expect(validateObjectInput("bed", rect).success).toBe(true);
    expect(validateObjectInput("building", polygon).success).toBe(true);
    expect(validateObjectInput("path", line).success).toBe(true);
    expect(validateObjectInput("other", point).success).toBe(true);
    expect(validateObjectInput("other", polygon).success).toBe(true);
  });

  it("rejects geometry that does not match the kind", () => {
    expect(validateObjectInput("tree", line)).toEqual({ success: false, error: "objectInvalid" });
    expect(validateObjectInput("bed", point).success).toBe(false);
    expect(validateObjectInput("path", polygon).success).toBe(false);
    expect(validateObjectInput("greenhouse", polygon).success).toBe(false);
    expect(validateObjectInput("other", rect).success).toBe(false);
  });

  it("rejects an unknown kind", () => {
    expect(validateObjectInput("spaceship" as never, point).success).toBe(false);
  });

  it("validates attributes per kind and rejects unknown keys", () => {
    expect(
      validateObjectInput("tree", point, { variety: "Antonovka", plantedYear: 2015 }).success,
    ).toBe(true);
    expect(validateObjectInput("tree", point, { plantedYear: 1.5 }).success).toBe(false);
    expect(validateObjectInput("tree", point, { bogus: 1 }).success).toBe(false);
    expect(validateObjectInput("bed", rect, { variety: "x" }).success).toBe(false);
    expect(validateObjectInput("tree", point, "nope").success).toBe(false);
  });

  it("never lets a user create a lawn, but allows a system write", () => {
    expect(validateObjectInput("lawn", multipolygon).success).toBe(false);
    expect(validateObjectInput("lawn", multipolygon, {}, "system").success).toBe(true);
    // A plain polygon is no longer a valid lawn shape, even for the system.
    expect(validateObjectInput("lawn", polygon, {}, "system").success).toBe(false);
  });

  it("rejects a user-supplied multipolygon for every kind", () => {
    for (const kind of OBJECT_KINDS) {
      expect(validateObjectInput(kind, multipolygon).success).toBe(false);
      if (kind !== "lawn")
        expect(validateObjectInput(kind, multipolygon, {}, "system").success).toBe(false);
    }
  });
});

describe("plantedYear bounds", () => {
  it.each([
    [1799, false],
    [1800, true],
    [2200, true],
    [2201, false],
  ])("year %i accepted=%s", (year, ok) => {
    expect(validateObjectInput("tree", point, { plantedYear: year }).success).toBe(ok);
  });
});

describe("kind x geometry matrix", () => {
  const samples: Record<GeometryType, unknown> = { point, rect, polygon, line, multipolygon };
  const types = Object.keys(samples) as GeometryType[];

  for (const kind of OBJECT_KINDS) {
    for (const type of types) {
      const allowed = (OBJECT_CATALOG[kind].geometry as readonly GeometryType[]).includes(type);
      it(`${kind} + ${type}: user=${allowed && kind !== "lawn"} system=${allowed}`, () => {
        expect(validateObjectInput(kind, samples[type]).success).toBe(allowed && kind !== "lawn");
        expect(validateObjectInput(kind, samples[type], {}, "system").success).toBe(allowed);
      });
    }
  }

  it("matches the intended accept set exactly", () => {
    const accepted = OBJECT_KINDS.flatMap((k) =>
      types
        .filter((t) => validateObjectInput(k, samples[t], {}, "system").success)
        .map((t) => `${k}:${t}`),
    );
    expect(accepted.sort()).toEqual(
      [
        "bed:rect",
        "tree:point",
        "bush:point",
        "greenhouse:rect",
        "building:polygon",
        "other:point",
        "other:polygon",
        "patch:polygon",
        "plant:point",
        "path:line",
        "hedge:line",
        "water:polygon",
        "lawn:multipolygon",
      ].sort(),
    );
  });
});

describe("validateObjectInput: self-intersecting polygons (server-side)", () => {
  const bowTie = {
    type: "polygon",
    points: [
      [0, 0],
      [4, 4],
      [4, 0],
      [0, 4],
    ],
  };
  it("rejects a bow-tie polygon from users for every polygon kind", () => {
    for (const kind of ["patch", "building", "water", "other"] as const) {
      expect(validateObjectInput(kind, bowTie)).toEqual({ success: false, error: "objectInvalid" });
    }
  });
  it("still accepts a simple polygon, a crossing LINE, rects and the system lawn", () => {
    expect(validateObjectInput("patch", polygon).success).toBe(true);
    const crossing = { type: "line", points: bowTie.points };
    expect(validateObjectInput("path", crossing).success).toBe(true);
    expect(validateObjectInput("bed", rect).success).toBe(true);
    expect(validateObjectInput("lawn", multipolygon, {}, "system").success).toBe(true);
  });
  it("lets system writes through (they are not user input)", () => {
    const lopsided = {
      type: "polygon",
      points: [
        [0, 0],
        [6, 0],
        [0, 2],
        [4, 4],
      ],
    };
    expect(validateObjectInput("patch", lopsided).success).toBe(false);
    expect(validateObjectInput("patch", lopsided, {}, "system").success).toBe(true);
  });
});

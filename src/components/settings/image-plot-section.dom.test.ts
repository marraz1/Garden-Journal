// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { PixelPoint } from "@/lib/image-plan";
import type { StoredImage } from "@/lib/image-settings";
import { ringPxToLngLat, seedRingPx } from "@/lib/image-wizard/outline";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  refresh: vi.fn(),
  scrollIntoView: vi.fn(),
  updateBoundary: vi.fn(),
  updateBackground: vi.fn(),
  discard: vi.fn(),
  upload: vi.fn(),
  prepare: vi.fn(),
  toastSuccess: vi.fn(),
  outline: null as null | { onRing: (r: PixelPoint[]) => void; ringPx: PixelPoint[] | null },
}));

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("sonner", () => ({ toast: { success: h.toastSuccess, error: vi.fn() } }));
vi.mock("@/actions/gardens", () => ({ updateGardenBoundary: h.updateBoundary }));
vi.mock("@/actions/garden-image", () => ({
  updateGardenBackground: h.updateBackground,
  discardPendingBackground: h.discard,
}));
vi.mock("@/lib/background-upload", () => ({ uploadBackgroundImage: h.upload }));
vi.mock("@/lib/images", () => ({
  prepareBackgroundImage: h.prepare,
  BackgroundImageError: class extends Error {},
}));
// Real step, but capture its props so a test can move the outline without dragging.
vi.mock("@/components/image-wizard/outline-step", async (orig) => {
  const actual = await orig<typeof import("@/components/image-wizard/outline-step")>();
  return {
    OutlineStep: (p: Parameters<typeof actual.OutlineStep>[0]) => {
      h.outline = p;
      return createElement(actual.OutlineStep, p);
    },
  };
});

import { ImagePlotSection } from "./image-plot-section";

const SRC = "https://abc.public.blob.vercel-storage.com/backgrounds/u1/old.webp";
const IMAGE: StoredImage = {
  src: SRC,
  pathname: "backgrounds/u1/old.webp",
  widthPx: 1000,
  heightPx: 800,
  mpp: 0.05, // 50 x 40 m
};
const RING_PX: PixelPoint[] = [
  [300, 200],
  [700, 200],
  [700, 600],
  [300, 600],
];
const SIZE = { widthPx: 1000, heightPx: 800 };
const RING = ringPxToLngLat(RING_PX, SIZE, 0.05);

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", undefined);
  vi.stubGlobal("URL", Object.assign(URL, { revokeObjectURL: vi.fn(), createObjectURL: vi.fn() }));
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    width: 800,
    height: 600,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 800,
    bottom: 600,
    toJSON() {},
  });
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return 0;
  });
  // jsdom has no layout: record the calls instead.
  Element.prototype.scrollIntoView = h.scrollIntoView;
  h.scrollIntoView.mockReset();
  h.outline = null;
  h.refresh.mockReset();
  h.toastSuccess.mockReset();
  h.updateBoundary.mockReset().mockResolvedValue({ ok: true, data: undefined });
  h.discard.mockReset().mockResolvedValue({ ok: true });
  h.updateBackground.mockReset().mockResolvedValue({ ok: true, data: undefined });
  h.upload.mockReset().mockResolvedValue({
    url: "https://abc.public.blob.vercel-storage.com/backgrounds/u1/new.webp",
    pathname: "backgrounds/u1/new.webp",
    widthPx: 1000,
    heightPx: 800,
  });
  h.prepare.mockReset().mockResolvedValue({
    file: new File(["x"], "a.webp", { type: "image/webp" }),
    previewUrl: "blob:new",
    widthPx: 1000,
    heightPx: 800,
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mount(
  props: Partial<Parameters<typeof ImagePlotSection>[0]> = {},
  locale: "en" | "lt" = "en",
) {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : lt,
        children: createElement(ImagePlotSection, {
          gardenId: "g1",
          userId: "u1",
          ring: RING,
          areaM2: 400,
          address: "Sodu g. 1",
          image: IMAGE,
          canManage: true,
          ...props,
        }),
      }),
    );
  });
}

const q = <T extends Element = HTMLElement>(sel: string) =>
  host.ownerDocument.querySelector<T>(sel);
const btn = (text: string) =>
  [...host.ownerDocument.querySelectorAll("button")].find((b) => b.textContent?.includes(text));
const text = () => host.ownerDocument.body.textContent ?? "";

async function click(el: Element | undefined) {
  await act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
/** The pinned row must not sit in a scrolling panel (the dialog itself may scroll on short screens). */
const pinned = (b: HTMLElement | undefined) => {
  const scroller = b!.closest(".overflow-y-auto");
  return scroller === null || scroller === q('[role="dialog"]');
};
const decimal = () => q<HTMLInputElement>("input[inputmode=decimal]")!;

describe("who sees the controls (AC3)", () => {
  it("a non-owner sees the summary and no edit controls", async () => {
    await mount({ canManage: false });
    expect(text()).toContain("400 m²");
    expect(text()).toContain("Only the owner can change the plot.");
    expect(btn("Edit outline")).toBeUndefined();
    expect(btn("Change scale")).toBeUndefined();
    expect(btn("Replace picture")).toBeUndefined();
    expect(q('[role="dialog"]')).toBeNull();
  });

  it("an owner sees all three, in Lithuanian with 'paveikslėlį'", async () => {
    await mount({}, "lt");
    expect(btn("Redaguoti kontūrą")).toBeDefined();
    expect(btn("Keisti mastelį")).toBeDefined();
    expect(btn("Pakeisti paveikslėlį")).toBeDefined();
  });

  it("a picture that failed the origin check offers only Replace", async () => {
    await mount({ image: { ...IMAGE, src: null } });
    expect(btn("Edit outline")).toBeUndefined();
    expect(btn("Change scale")).toBeUndefined();
    expect(btn("Replace picture")).toBeDefined();
    expect(text()).toContain("could not be shown");
  });
});

describe("unreadable stored outline (#175)", () => {
  it("still gets the image section: summary, Replace picture and a draw-outline editor", async () => {
    await mount({ ring: null });
    expect(q('svg[role="img"]')).not.toBeNull();
    expect(q("polygon")).toBeNull();
    expect(text()).toContain("could not be read");
    expect(btn("Replace picture")).toBeDefined();
    expect(btn("Change scale")).toBeDefined();
    expect(btn("Draw outline")).toBeDefined();
    expect(btn("Edit outline")).toBeUndefined();
  });

  it("the outline editor starts from the wizard seed and saves it without edits", async () => {
    await mount({ ring: null });
    await click(btn("Draw outline"));
    expect(h.outline!.ringPx).toEqual(seedRingPx(SIZE, 0.05));
    await click(btn("Save"));
    expect(h.updateBoundary).toHaveBeenCalledTimes(1);
    expect(h.refresh).toHaveBeenCalled();
  });

  it("Cancel on the untouched seed closes without asking", async () => {
    await mount({ ring: null });
    await click(btn("Draw outline"));
    await click(btn("Cancel"));
    expect(q('[role="dialog"]')).toBeNull();
  });

  it("Replace picture works with no outline to check against", async () => {
    await mount({ ring: null });
    await click(btn("Replace picture"));
    expect(q('[role="dialog"]')).not.toBeNull();
    expect(text()).toContain("Replace picture");
  });

  it("a read-only member sees the summary and note only", async () => {
    await mount({ ring: null, canManage: false });
    expect(btn("Draw outline")).toBeUndefined();
    expect(btn("Replace picture")).toBeUndefined();
  });
});

describe("edit outline (AC1)", () => {
  async function open() {
    await mount();
    await click(btn("Edit outline"));
  }
  const moved: PixelPoint[] = [
    [300, 200],
    [800, 200],
    [800, 600],
    [300, 600],
  ];

  it("opens over the picture with a pinned Cancel/Save row and Save off until changed", async () => {
    await open();
    expect(q('[role="dialog"]')).not.toBeNull();
    expect(btn("Save")!.disabled).toBe(true);
    // The pinned row is not inside the scrolling panel.
    expect(pinned(btn("Save"))).toBe(true);
    expect(pinned(btn("Cancel"))).toBe(true);
  });

  it("saves the edited outline as a closed lng/lat polygon and refreshes the page", async () => {
    await open();
    await act(async () => h.outline!.onRing(moved));
    expect(btn("Save")!.disabled).toBe(false);
    await click(btn("Save"));
    expect(h.updateBoundary).toHaveBeenCalledTimes(1);
    const [id, payload] = h.updateBoundary.mock.calls[0];
    expect(id).toBe("g1");
    const ring = payload.coordinates[0];
    expect(payload.type).toBe("Polygon");
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual(ring[4]);
    expect(h.toastSuccess).toHaveBeenCalledWith("Outline saved");
    expect(h.refresh).toHaveBeenCalled();
    expect(q('[role="dialog"]')).toBeNull();
  });

  it("does not offer Save for an outline the server would refuse", async () => {
    await open();
    // Bow-tie: self-intersecting.
    await act(async () =>
      h.outline!.onRing([
        [300, 200],
        [700, 600],
        [700, 200],
        [300, 600],
      ]),
    );
    expect(btn("Save")!.disabled).toBe(true);
    expect(h.updateBoundary).not.toHaveBeenCalled();
  });

  it("shows the server's refusal and stays open", async () => {
    h.updateBoundary.mockResolvedValueOnce({ ok: false, error: "forbidden" });
    await open();
    await act(async () => h.outline!.onRing(moved));
    await click(btn("Save"));
    expect(q('[role="dialog"] [role="alert"]')).not.toBeNull();
    expect(h.refresh).not.toHaveBeenCalled();
    expect(q('[role="dialog"]')).not.toBeNull();
  });

  it("a double tap on Save sends once", async () => {
    let release!: (v: unknown) => void;
    h.updateBoundary.mockImplementationOnce(() => new Promise((r) => (release = r)));
    await open();
    await act(async () => h.outline!.onRing(moved));
    const save = btn("Save")!;
    // Both taps land before React re-renders, so only the ref guard (not the
    // disabled button) can stop the second one.
    await act(async () => {
      for (let i = 0; i < 2; i++) {
        save.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      }
    });
    await act(async () => release({ ok: true, data: undefined }));
    expect(h.updateBoundary).toHaveBeenCalledTimes(1);
  });

  it("Cancel closes at once when nothing changed, and asks first when it did", async () => {
    await open();
    await click(btn("Cancel"));
    expect(q('[role="dialog"]')).toBeNull();

    await click(btn("Edit outline"));
    await act(async () => h.outline!.onRing(moved));
    await click(btn("Cancel"));
    expect(q('[role="alertdialog"]')).not.toBeNull();
    await click(btn("Keep editing"));
    expect(q('[role="dialog"]')).not.toBeNull();
    await click(btn("Cancel"));
    await click(btn("Discard"));
    expect(q('[role="dialog"]')).toBeNull();
    expect(h.updateBoundary).not.toHaveBeenCalled();
  });
});

describe("change scale (AC2)", () => {
  async function open() {
    await mount();
    await click(btn("Change scale"));
  }

  it("starts from the current width and will not continue until the scale changes", async () => {
    await open();
    expect(decimal().value).toBe("50");
    expect(btn("Next")!.disabled).toBe(true);
    expect(text()).toContain("This is the current scale");
    expect(pinned(btn("Next"))).toBe(true);
  });

  it("shows ONE heading in the sheet, not the sheet title plus the step title (#212)", async () => {
    await open();
    const dialog = q('[role="dialog"]')!;
    expect([...dialog.querySelectorAll("h1, h2")].map((h) => h.textContent)).toEqual([
      "Change scale",
    ]);
  });

  it("scrolls the preview back into view after a save (#212)", async () => {
    await open();
    await type(decimal(), "60");
    await click(btn("Next"));
    await click(btn("Save"));
    expect(h.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(h.scrollIntoView.mock.contexts[0]).toBe(q('svg[role="img"]'));
    expect(h.scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  });

  it("does not scroll when the sheet is cancelled (#212)", async () => {
    await open();
    await click(btn("Cancel"));
    expect(h.scrollIntoView).not.toHaveBeenCalled();
  });

  it("confirm step shows the picture instead of an empty area (#212)", async () => {
    await open();
    await type(decimal(), "60");
    await click(btn("Next"));
    const preview = q('[data-testid="confirm-preview"]')!;
    expect(preview.querySelector("img")!.getAttribute("src")).toBe(SRC);
    expect(preview.className).toContain("flex-1");
    // The panel no longer hugs the bottom of an empty column.
    expect(q('[role="note"]')!.closest(".mt-auto")).toBeNull();
  });

  it("warns that objects keep their metre positions, then saves without uploading", async () => {
    await open();
    await type(decimal(), "60");
    await click(btn("Next"));
    expect(q('[role="note"]')!.textContent).toContain("positions in metres");
    expect(q('[role="note"]')!.textContent).toContain("re-centred");
    expect(q('[data-testid="confirm-scale"]')!.textContent).toContain("60 × 48 m");
    expect(h.updateBackground).not.toHaveBeenCalled(); // nothing is written before Save
    await click(btn("Save"));
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.updateBackground).toHaveBeenCalledTimes(1);
    const [id, payload] = h.updateBackground.mock.calls[0];
    expect(id).toBe("g1");
    expect(payload.background).toMatchObject({
      url: SRC,
      pathname: "backgrounds/u1/old.webp",
      widthPx: 1000,
      heightPx: 800,
    });
    expect(payload.background.mPerPx).toBeCloseTo(0.06, 10);
    expect(h.toastSuccess).toHaveBeenCalledWith("Scale saved");
    expect(h.refresh).toHaveBeenCalled();
  });

  it("blocks a scale that would push the outline off the picture", async () => {
    await open();
    await type(decimal(), "10"); // 10 x 8 m; the outline is 20 x 20 m
    expect(q('[role="alert"]')!.textContent).toContain("outside the image");
    expect(btn("Next")!.disabled).toBe(true);
  });

  it("shows the server's refusal (objects would fall outside) and allows going Back", async () => {
    h.updateBackground.mockResolvedValueOnce({ ok: false, error: "backgroundTooSmall" });
    await open();
    await type(decimal(), "30");
    await click(btn("Next"));
    await click(btn("Save"));
    expect(text()).toContain("outside the image");
    expect(h.refresh).not.toHaveBeenCalled();
    await click(btn("Back"));
    expect(decimal().value).toBe("30");
  });

  it("Escape with changes asks before discarding", async () => {
    await open();
    await type(decimal(), "60");
    await act(async () => {
      q('[role="dialog"]')!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(q('[role="alertdialog"]')).not.toBeNull();
  });
});

describe("replace picture (AC2, AC4 wiring)", () => {
  async function chooseFile() {
    const input = q<HTMLInputElement>('[data-testid="image-file-input"]')!;
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [new File(["x"], "a.png", { type: "image/png" })],
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  async function toConfirm() {
    await mount();
    await click(btn("Replace picture"));
    expect(btn("Next")!.disabled).toBe(true);
    await chooseFile();
    expect(h.upload).not.toHaveBeenCalled(); // not uploaded when picked
    await click(btn("Next"));
    await type(decimal(), "25"); // 500 px line = 25 m -> 0.05 m/px
    await click(btn("Next"));
  }

  it("uploads for this garden at Save, then updates once; the page refreshes", async () => {
    await toConfirm();
    expect(q('[role="note"]')!.textContent).toContain("positions in metres");
    expect(text()).toContain("previous picture is deleted");
    expect(h.upload).not.toHaveBeenCalled();
    await click(btn("Save"));
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.upload.mock.calls[0][1]).toEqual({ userId: "u1", gardenId: "g1" });
    expect(h.updateBackground).toHaveBeenCalledTimes(1);
    expect(h.updateBackground.mock.calls[0][1].background).toMatchObject({
      url: "https://abc.public.blob.vercel-storage.com/backgrounds/u1/new.webp",
      pathname: "backgrounds/u1/new.webp",
      mPerPx: 0.05,
    });
    expect(h.toastSuccess).toHaveBeenCalledWith("Picture replaced");
    expect(h.refresh).toHaveBeenCalled();
  });

  it("a retry after a server refusal does not upload the same file twice", async () => {
    h.updateBackground.mockResolvedValueOnce({ ok: false, error: "backgroundTooSmall" });
    await toConfirm();
    await click(btn("Save"));
    await click(btn("Save"));
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.updateBackground).toHaveBeenCalledTimes(2);
  });

  it("uploads again after the server refused the stored file", async () => {
    h.updateBackground.mockResolvedValueOnce({ ok: false, error: "backgroundUrlInvalid" });
    await toConfirm();
    await click(btn("Save"));
    await click(btn("Save"));
    expect(h.upload).toHaveBeenCalledTimes(2);
  });

  it("discards the uploaded file when a different picture is picked after a refusal", async () => {
    h.updateBackground.mockResolvedValueOnce({ ok: false, error: "backgroundTooSmall" });
    await toConfirm();
    await click(btn("Save"));
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.discard).not.toHaveBeenCalled();
    await click(btn("Back"));
    await click(btn("Back"));
    await chooseFile();
    expect(h.discard).toHaveBeenCalledTimes(1);
    expect(h.discard).toHaveBeenCalledWith({
      url: "https://abc.public.blob.vercel-storage.com/backgrounds/u1/new.webp",
      pathname: "backgrounds/u1/new.webp",
    });
  });

  it("does not discard anything when nothing was uploaded", async () => {
    await toConfirm();
    await click(btn("Back"));
    await click(btn("Back"));
    await chooseFile();
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.discard).not.toHaveBeenCalled();
  });

  it("reports a failed upload and writes nothing", async () => {
    h.upload.mockRejectedValueOnce(new Error("network"));
    await toConfirm();
    await click(btn("Save"));
    expect(text()).toContain("could not be uploaded");
    expect(h.updateBackground).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  link: vi.fn(),
  discard: vi.fn(),
  upload: vi.fn(),
  replace: vi.fn(),
  prepare: vi.fn(),
}));
vi.mock("@/actions/garden-image", () => ({
  linkV1PlanToImage: h.link,
  discardPendingBackground: h.discard,
}));
vi.mock("@/lib/background-upload", () => ({ uploadBackgroundImage: h.upload }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: h.replace, refresh: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/images", () => ({
  prepareBackgroundImage: h.prepare,
  BackgroundImageError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));

import { LinkV1ImageWizard } from "./link-v1-image-wizard";

const GRID = { cols: 10, rows: 8 };
const BEDS = [
  { gridX: 0, gridY: 0, gridW: 3, gridH: 2 },
  { gridX: 5, gridY: 3, gridW: 2, gridH: 2 },
];

let container: HTMLDivElement;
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
  h.link.mockReset().mockResolvedValue({ ok: true, data: { linked: 2 } });
  h.discard.mockReset().mockResolvedValue({ ok: true });
  h.upload.mockReset().mockResolvedValue({
    url: "https://abc.public.blob.vercel-storage.com/backgrounds/u1/x.webp",
    pathname: "backgrounds/u1/x.webp",
    widthPx: 1000,
    heightPx: 800,
  });
  h.replace.mockReset();
  h.prepare.mockReset().mockResolvedValue({
    file: new File(["x"], "a.webp", { type: "image/webp" }),
    previewUrl: "blob:plot",
    widthPx: 1000,
    heightPx: 800,
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mount(locale: "en" | "lt" = "en") {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : lt,
        children: createElement(LinkV1ImageWizard, {
          gardenId: "g1",
          userId: "u1",
          grid: GRID,
          beds: BEDS,
        }),
      }),
    );
  });
}

const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector<T>(sel);
const byText = (text: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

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

const next = () => click(byText("Next"));

async function toPlacement() {
  await mount();
  await chooseFile();
  await next();
  await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "25");
  await next();
  await next();
}

describe("placement panel on short phones (#212)", () => {
  it("wraps the cell-size and rotation rows and fits between the bars", async () => {
    await toPlacement();
    const panel = q('[data-testid="place-panel"]')!;
    const root = panel.parentElement!;
    expect(root.className).not.toContain("min-h-[30rem]");
    expect(root.className).toContain("100dvh-6rem-var(--bottom-nav-h");
    expect(root.className).toContain("landscape-short:flex-row");
    // Sideways the heading gives way so the rotation slider is on screen (#219).
    expect(panel.querySelector("h2")!.className).toContain("landscape-short:sr-only");
    expect(panel.firstElementChild!.className).toContain("landscape-short:gap-2");
    expect(root.className).toContain("-mb-28");
    // "Cell size, m" must not be squeezed to three lines: the row wraps instead.
    for (const id of ["v1-cell-size", "v1-rotation"]) {
      const row = panel.querySelector(`label[for="${id}"]`)!.parentElement!;
      expect(row.className).toContain("flex-wrap");
    }
    // The slider keeps a usable width of its own.
    expect(q("#v1-rotation")!.parentElement!.className).toContain("min-w-40");
    // The hint follows the controls; the step counter hides on short screens.
    const cell = q("#v1-cell-size")!;
    const hint = [...panel.querySelectorAll("p")].find((p) => p.textContent?.includes("Drag"));
    expect(cell.compareDocumentPosition(hint!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(panel.querySelector(".short\\:hidden")).not.toBeNull();
  });
});

describe("pending upload cleanup (#169)", () => {
  it("discards the uploaded file when a different picture is picked after a failed save", async () => {
    h.link.mockResolvedValueOnce({ ok: false, error: "alreadyLinked" });
    await toPlacement();
    await click(byText("Save"));
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.discard).not.toHaveBeenCalled();
    await click(byText("Back"));
    await click(byText("Back"));
    await click(byText("Back"));
    await chooseFile();
    expect(h.discard).toHaveBeenCalledTimes(1);
    expect(h.discard).toHaveBeenCalledWith({
      url: "https://abc.public.blob.vercel-storage.com/backgrounds/u1/x.webp",
      pathname: "backgrounds/u1/x.webp",
    });
  });

  it("does not discard anything when nothing was uploaded", async () => {
    await mount();
    await chooseFile();
    await chooseFile();
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.discard).not.toHaveBeenCalled();
  });
});

describe("V1 plan link on a picture, end to end with no Google (AC1)", () => {
  it("picture -> scale -> outline -> place -> link", async () => {
    await mount();
    await chooseFile();
    expect(h.upload).not.toHaveBeenCalled(); // not uploaded when picked
    await next();
    await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "25");
    await next();
    await next();

    // The old grid is drawn over the picture, with its two beds.
    expect(q('[role="region"]')!.getAttribute("aria-label")).toBe("Old plan on the picture");
    expect(q('[data-testid="old-plan-block"]')).not.toBeNull();
    expect(container.textContent).toContain("2 beds");

    await click(byText("Save"));
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.link).toHaveBeenCalledTimes(1);
    expect(h.link.mock.calls[0][0]).toBe("g1");
    const input = h.link.mock.calls[0][1];
    expect(input).toMatchObject({
      rotationDeg: 0,
      background: { widthPx: 1000, heightPx: 800, mPerPx: 0.05, pathname: "backgrounds/u1/x.webp" },
    });
    expect(input.cellM).toBeGreaterThan(0);
    expect(input.boundary.type).toBe("Polygon");
    expect(h.replace).toHaveBeenCalledWith("/plan");
  });

  it("changing the cell size and rotation changes what is sent", async () => {
    await toPlacement();
    await type(q<HTMLInputElement>("#v1-cell-size")!, "1.5");
    await type(q<HTMLInputElement>("#v1-rotation")!, "30");
    await click(byText("Save"));
    expect(h.link.mock.calls[0][1]).toMatchObject({ cellM: 1.5, rotationDeg: 30 });
  });

  it("holds Save back for an invalid cell size and for a plan that leaves the picture", async () => {
    await toPlacement();
    await type(q<HTMLInputElement>("#v1-cell-size")!, "0");
    expect(byText("Save").disabled).toBe(true);
    expect(container.textContent).toContain("Enter a size between");
    await type(q<HTMLInputElement>("#v1-cell-size")!, "9");
    // 10 x 8 cells of 9 m do not fit a 50 x 40 m picture.
    expect(byText("Save").disabled).toBe(true);
    expect(container.textContent).toContain("must stay inside the image");
    expect(h.link).not.toHaveBeenCalled();
  });

  it("shows a localized server error and retries without uploading again", async () => {
    h.link.mockResolvedValueOnce({ ok: false, error: "alreadyLinked" });
    await toPlacement();
    await click(byText("Save"));
    expect(q('[role="alert"]')!.textContent).toContain("already on the map");
    expect(h.replace).not.toHaveBeenCalled();
    await click(byText("Save"));
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.link).toHaveBeenCalledTimes(2);
    expect(h.replace).toHaveBeenCalledWith("/plan");
  });

  it("reports a failed upload and does not call the action", async () => {
    h.upload.mockRejectedValueOnce(new Error("net"));
    await toPlacement();
    await click(byText("Save"));
    expect(container.textContent).toContain("could not be uploaded");
    expect(h.link).not.toHaveBeenCalled();
  });

  it("keeps the placement controls and Back reachable in Lithuanian", async () => {
    await mount("lt");
    await chooseFile();
    await click(byText("Toliau"));
    await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "25");
    await click(byText("Toliau"));
    await click(byText("Toliau"));
    expect(q('[role="region"]')!.getAttribute("aria-label")).toBe("Senas planas paveikslėlyje");
    await click(byText("Atgal"));
    expect(q('[data-testid="outline-metrics"]')).not.toBeNull();
  });
});

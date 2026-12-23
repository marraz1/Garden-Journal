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
  create: vi.fn(),
  discard: vi.fn(),
  upload: vi.fn(),
  replace: vi.fn(),
  prepare: vi.fn(),
}));
vi.mock("@/actions/garden-image", () => ({
  createGardenFromImage: h.create,
  discardPendingBackground: h.discard,
}));
vi.mock("@/lib/background-upload", () => ({ uploadBackgroundImage: h.upload }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ replace: h.replace }) }));
vi.mock("@/lib/images", () => ({
  prepareBackgroundImage: h.prepare,
  BackgroundImageError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));

import { BackgroundImageError } from "@/lib/images";
import { NewImageGardenWizard } from "./new-image-garden-wizard";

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
  h.create.mockReset().mockResolvedValue({ ok: true, data: { id: "g1" } });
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
        children: createElement(NewImageGardenWizard, { userId: "u1" }),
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

async function key(el: Element, k: string, init: KeyboardEventInit = {}) {
  await act(async () => {
    el.dispatchEvent(
      new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }),
    );
  });
}

const next = () => click(byText("Next"));

describe("image wizard, end to end with no Google (AC1)", () => {
  it("image -> scale -> outline -> review -> create", async () => {
    await mount();
    expect(byText("Next").disabled).toBe(true);
    await chooseFile();
    expect(h.prepare).toHaveBeenCalledTimes(1);
    expect(h.upload).not.toHaveBeenCalled(); // not uploaded when picked
    await next();

    // Scale: needs a length first.
    expect(byText("Next").disabled).toBe(true);
    await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "25");
    expect(q('[data-testid="scale-result"]')!.textContent).toContain("50 × 40 m");
    expect(q('[data-testid="scale-result"]')!.textContent).toContain("5 cm");
    await next();

    // Outline: seeded, valid, metrics live.
    expect(q('[data-testid="outline-metrics"]')!.textContent).toContain("500 m²");
    await next();

    // Review.
    await type(q<HTMLInputElement>("input[id$=-address]")!, "Sodu g. 1");
    await act(async () => {
      q<HTMLFormElement>("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.create).toHaveBeenCalledTimes(1);
    const input = h.create.mock.calls[0][0];
    expect(input).toMatchObject({
      name: "My garden",
      address: "Sodu g. 1",
      background: { widthPx: 1000, heightPx: 800, mPerPx: 0.05, pathname: "backgrounds/u1/x.webp" },
    });
    expect(h.replace).toHaveBeenCalledWith("/plan");
  });

  it("keeps the image and scale across Back and forward (AC4)", async () => {
    await mount();
    await chooseFile();
    await next();
    await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "25");
    await next();
    await click(byText("Back"));
    expect(q<HTMLInputElement>("input[inputmode=decimal]")!.value).toBe("25");
    await click(byText("Back"));
    expect(q<HTMLImageElement>("img")!.getAttribute("src")).toBe("blob:plot");
    expect(byText("Next").disabled).toBe(false);
  });

  it("shows a localized error for each unreadable, small and large file", async () => {
    await mount();
    for (const [code, text] of [
      ["imageUnreadable", "could not be read"],
      ["imageTooSmall", "too small"],
      ["imageTooLarge", "too large"],
    ] as const) {
      h.prepare.mockRejectedValueOnce(new BackgroundImageError(code));
      await chooseFile();
      expect(q('[role="alert"]')!.textContent).toContain(text);
    }
    expect(byText("Next").disabled).toBe(true);
  });

  it("maps a server error to its localized message and allows a retry", async () => {
    h.create.mockResolvedValueOnce({ ok: false, error: "ringOutsideImage" });
    await mount();
    await chooseFile();
    await next();
    await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "25");
    await next();
    await next();
    const submit = () =>
      act(async () => {
        q<HTMLFormElement>("form")!.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      });
    await submit();
    expect(container.textContent).toContain("The boundary must stay inside the image.");
    expect(h.replace).not.toHaveBeenCalled();
    await submit();
    expect(h.upload).toHaveBeenCalledTimes(1); // no second upload on retry
    expect(h.replace).toHaveBeenCalledWith("/plan");
  });
});

describe("review submit (D-1..D-4 follow-ups)", () => {
  async function toReview() {
    await mount();
    await chooseFile();
    await next();
    await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "25");
    await next();
    await next();
  }
  const submit = () =>
    act(async () => {
      q<HTMLFormElement>("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

  it("drops the stored URL after backgroundUrlInvalid and uploads again on retry", async () => {
    h.create.mockResolvedValueOnce({ ok: false, error: "backgroundUrlInvalid" });
    await toReview();
    await submit();
    expect(container.textContent).toContain("The background image is not valid");
    expect(h.upload).toHaveBeenCalledTimes(1);
    await submit();
    expect(h.upload).toHaveBeenCalledTimes(2);
    expect(h.replace).toHaveBeenCalledWith("/plan");
  });

  it("a double submit uploads and creates once", async () => {
    let release!: (v: unknown) => void;
    h.upload.mockImplementationOnce(() => new Promise((r) => (release = r)));
    await toReview();
    await submit();
    await submit();
    await act(async () => {
      release({
        url: "https://abc.public.blob.vercel-storage.com/backgrounds/u1/x.webp",
        pathname: "backgrounds/u1/x.webp",
        widthPx: 1000,
        heightPx: 800,
      });
    });
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.create).toHaveBeenCalledTimes(1);
  });

  it("shows a server address error next to the address field", async () => {
    h.create.mockResolvedValueOnce({
      ok: false,
      error: "required",
      fieldErrors: { address: ["tooLong"] },
    });
    await toReview();
    await submit();
    const input = q<HTMLInputElement>("input[id$=-address]")!;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(container.textContent).toContain("Text is too long");
  });

  it("keeps Back and Create outside the scrolling part of the scale and outline panels (D-1)", async () => {
    await mount();
    await chooseFile();
    await next();
    for (let i = 0; i < 2; i++) {
      const nextBtn = byText("Next");
      const scroller = nextBtn.closest(".overflow-y-auto");
      expect(scroller).toBeNull();
      if (i === 0) {
        await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "25");
        await next();
      }
    }
  });
});

describe("pending upload cleanup (#169)", () => {
  it("discards the uploaded file when a different picture is picked after a failed save", async () => {
    h.create.mockResolvedValueOnce({ ok: false, error: "ringOutsideImage" });
    await mount();
    await chooseFile();
    await next();
    await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "25");
    await next();
    await next();
    await act(async () => {
      q<HTMLFormElement>("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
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

describe("scale step controls (AC5)", () => {
  async function toScale(locale: "en" | "lt" = "en") {
    await mount(locale);
    await chooseFile();
    await click(byText(locale === "en" ? "Next" : "Toliau"));
  }

  it("fits short phones: no fixed minimum height, input before the hint, chrome hidden (#212)", async () => {
    await toScale();
    const root = q('[data-testid="scale-panel"]')!.parentElement!;
    // A 30rem minimum pushed Back/Next under the tab bar on 568 px screens.
    expect(root.className).not.toContain("min-h-[30rem]");
    expect(root.className).toContain("min-h-0");
    expect(root.className).toContain("100dvh-6rem-var(--bottom-nav-h");
    expect(root.className).toContain("landscape-short:flex-row");
    const panel = q('[data-testid="scale-panel"]')!;
    expect(panel.className).toContain("short:p-3");
    // The page must not scroll behind the tab bar: the shell's bottom padding is cancelled.
    expect(root.className).toContain("-mb-28");
    expect(root.className).toContain("md:-mb-10");
    // Sideways the panel is wide enough for the two-button mode toggle on one row (#219).
    expect(panel.className).toContain("landscape-short:w-[26rem]");
    expect(panel.className).toContain("landscape-short:max-w-[60%]");
    expect(panel.firstElementChild!.className).toContain("landscape-short:gap-2");
    expect(byText("I know the picture's width").className).toContain("landscape-short:px-2");
    // The "Step n of 4" row and the heading give way on short screens.
    expect(byText("Next").closest(".short\\:hidden")).toBeNull();
    expect(q("h1")!.className).toContain("short:sr-only");
    expect(panel.querySelector(".short\\:hidden")!.textContent).toContain("Step 2 of 4");
    // The field comes before the explanatory paragraph.
    const input = q("input[inputmode=decimal]")!;
    const hint = [...panel.querySelectorAll("p")].find((p) => p.textContent?.includes("Drag the"));
    expect(hint).toBeTruthy();
    expect(input.compareDocumentPosition(hint!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("reference-line ends are 44px buttons that nudge with the arrow keys", async () => {
    await toScale();
    const a = q<HTMLButtonElement>('[data-testid="line-end-a"]')!;
    expect(a.style.width).toBe("44px");
    expect(a.style.height).toBe("44px");
    const summary = () => container.textContent!.match(/The line is (\d+) px long/)![1];
    expect(summary()).toBe("500");
    await key(a, "ArrowRight");
    const small = Number(summary());
    expect(small).toBeLessThan(500);
    await key(a, "ArrowRight", { shiftKey: true });
    expect(Number(summary())).toBeLessThan(small - 5); // shift = bigger step
    await key(q('[data-testid="line-end-b"]')!, "ArrowLeft");
    expect(Number(summary())).toBeLessThan(small - 5);
  });

  it("typed pixel length is the fallback to dragging", async () => {
    await toScale();
    const details = q("details")!;
    const px = details.querySelector<HTMLInputElement>("input")!;
    await type(px, "200");
    expect(container.textContent).toContain("The line is 200 px long");
    await type(px, "99999");
    expect(container.textContent).toContain("The line would leave the picture");
  });

  it("width mode derives the height and gives the same scale", async () => {
    await toScale();
    await click(byText("I know the picture's width"));
    expect(q('[data-testid="scale-result"]')).toBeNull();
    await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "50");
    expect(q('[data-testid="derived-height"]')!.textContent).toContain("40");
    expect(q('[data-testid="scale-result"]')!.textContent).toContain("50 × 40 m");
    expect(q('[data-testid="scale-result"]')!.textContent).toContain("5 cm");
  });

  it("shows a localized error for a bad length", async () => {
    await toScale();
    await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "abc");
    expect(q('[role="alert"]')!.textContent).toContain("Enter the real length");
  });

  it("renders in Lithuanian", async () => {
    await toScale("lt");
    expect(container.textContent).toContain("Nustatykite mastelį");
    await type(q<HTMLInputElement>("input[inputmode=decimal]")!, "12,5");
    expect(q('[data-testid="scale-result"]')!.textContent).toContain("Paveikslėlis apima");
  });
});

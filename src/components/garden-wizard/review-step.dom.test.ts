// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { LngLat } from "@/lib/geo";
import { ReviewStep } from "./review-step";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  create: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("@/actions/gardens", () => ({ createGardenFromMap: h.create }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ replace: h.replace }) }));

const RING: LngLat[] = [
  [25.0, 54.0],
  [25.001, 54.0],
  [25.001, 54.001],
  [25.0, 54.001],
];

let host: HTMLDivElement;
let root: Root;
const onBack = vi.fn();
const onNameChange = vi.fn();

type Props = Partial<Parameters<typeof ReviewStep>[0]>;

async function mount(props: Props = {}, locale: "en" | "lt" = "en") {
  // Parent-owned name, like the wizard reducer.
  let name: string | null = props.name ?? null;
  const render = async () =>
    act(async () => {
      root.render(
        createElement(NextIntlClientProvider, {
          locale,
          messages: locale === "en" ? en : lt,
          children: createElement(ReviewStep, {
            boundary: RING,
            address: "Sodų g. 12, Pavyzdžių k., Lietuva",
            ...props,
            name,
            onBack,
            onNameChange: (n: string) => {
              name = n;
              onNameChange(n);
              void render();
            },
          }),
        }),
      );
    });
  await render();
}

const input = () => host.querySelector<HTMLInputElement>("input")!;
const submitBtn = () => host.querySelector<HTMLButtonElement>("button[type=submit]")!;
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

async function type(value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function submit() {
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  h.create.mockReset();
  h.replace.mockReset();
  onBack.mockReset();
  onNameChange.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("ReviewStep", () => {
  it("shows the plot preview, area and address, and pre-fills the name from the address", async () => {
    await mount();
    expect(host.querySelector("svg polygon")).not.toBeNull();
    expect(host.textContent).toContain("Sodų g. 12, Pavyzdžių k., Lietuva");
    expect(host.textContent).toMatch(/Area ≈ [\d,]+ m² · [\d.]+ a/);
    expect(input().value).toBe("Garden on Sodų g.");
    expect(host.querySelector("label")!.getAttribute("for")).toBe(input().id);
  });

  it("pre-fills the Lithuanian locative name in lt", async () => {
    await mount({}, "lt");
    expect(input().value).toBe("Sodas Sodų gatvėje");
    expect(host.textContent).toContain(lt.gardenReview.create);
  });

  it("falls back to the default name without an address and to the place text otherwise", async () => {
    await mount({ address: null });
    expect(input().value).toBe(en.gardenReview.defaultName);
    await mount({ address: "Pavyzdžių k., Lietuva" });
    expect(input().value).toBe("Pavyzdžių k.");
  });

  it("blocks an empty or invisible-only name with an inline, associated, focused error", async () => {
    await mount();
    await type("\u200b  ");
    await submit();
    expect(h.create).not.toHaveBeenCalled();
    const err = host.querySelector("[role=alert]")!;
    expect(err.textContent).toBe(en.errors.required);
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(input().getAttribute("aria-describedby")).toContain(err.id);
    expect(document.activeElement).toBe(input());
    // fixing it clears the error
    await type("Mano");
    expect(host.querySelector("[role=alert]")).toBeNull();
  });

  it.each(["boundaryTooLarge", "boundaryTooFar"] as const)(
    "shows the specific %s error, not a generic one",
    async (key) => {
      h.create.mockResolvedValue({ ok: false, error: key });
      await mount();
      await type("Mano sodas");
      await submit();
      await flush();
      expect(host.textContent).toContain(en.errors[key]);
      expect(host.textContent).not.toContain(en.errors.generic);
    },
  );

  it("creates once with the typed name, address and ring, then goes to the plan", async () => {
    h.create.mockResolvedValue({ ok: true, data: { id: "g1" } });
    await mount();
    await type("Mano sodas");
    await submit();
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.create).toHaveBeenCalledWith({
      name: "Mano sodas",
      address: "Sodų g. 12, Pavyzdžių k., Lietuva",
      boundary: { type: "Polygon", coordinates: [RING] },
    });
    expect(h.replace).toHaveBeenCalledWith("/plan");
  });

  it("double submit (Enter spam / double tap) creates one garden, even after success", async () => {
    let resolve!: (v: unknown) => void;
    h.create.mockReturnValue(new Promise((r) => (resolve = r)));
    await mount();
    await act(async () => {
      const f = host.querySelector("form")!;
      f.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      f.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(submitBtn().disabled).toBe(true);
    expect(submitBtn().textContent).toBe(en.gardenReview.creating);
    await submit();
    await act(async () => resolve({ ok: true, data: { id: "g1" } }));
    await submit();
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.replace).toHaveBeenCalledTimes(1);
    expect(submitBtn().disabled).toBe(true);
  });

  it.each([
    ["boundaryInvalid", en.errors.boundaryInvalid],
    ["boundaryTooSmall", en.errors.boundaryTooSmall],
    ["signInRequired", en.errors.signInRequired],
    ["generic", en.errors.generic],
    ["somethingUnknown", en.errors.generic],
  ])("shows %s inline, keeps the form, and allows a retry", async (key, text) => {
    h.create.mockResolvedValueOnce({ ok: false, error: key });
    await mount();
    await type("Mano sodas");
    await submit();
    const alert = host.querySelector("[role=alert]")!;
    expect(alert.textContent).toBe(text);
    expect(document.activeElement).toBe(alert);
    expect(input().value).toBe("Mano sodas");
    expect(h.replace).not.toHaveBeenCalled();
    expect(submitBtn().disabled).toBe(false);

    h.create.mockResolvedValueOnce({ ok: true, data: { id: "g1" } });
    await submit();
    expect(h.create).toHaveBeenCalledTimes(2);
    expect(h.replace).toHaveBeenCalledWith("/plan");
  });

  it("maps a server name error to the name field", async () => {
    h.create.mockResolvedValueOnce({
      ok: false,
      error: "required",
      fieldErrors: { name: ["tooLong"] },
    });
    await mount();
    await submit();
    expect(host.querySelector("[role=alert]")!.textContent).toBe(en.errors.tooLong);
    expect(document.activeElement).toBe(input());
  });

  it("treats a rejected action (network failure) as generic and unlocks", async () => {
    h.create.mockRejectedValueOnce(new Error("offline"));
    await mount();
    await submit();
    await flush();
    expect(host.querySelector("[role=alert]")!.textContent).toBe(en.errors.generic);
    expect(submitBtn().disabled).toBe(false);
  });

  it("Back is wired, and the typed name is reported upwards", async () => {
    await mount();
    await type("Abc");
    expect(onNameChange).toHaveBeenLastCalledWith("Abc");
    await act(async () => {
      [...host.querySelectorAll("button")].find((b) => b.type === "button")!.click();
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("refuses to render a form without a valid boundary", async () => {
    await mount({ boundary: null });
    expect(host.querySelector("form")).toBeNull();
    expect(host.textContent).toContain(en.gardenReview.noBoundary);
  });
});

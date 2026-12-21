// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { PlaceSearch } from "./place-search";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onSelect = vi.fn();

function mount(apiKey: string | null) {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(PlaceSearch, { apiKey, onSelect }),
      }),
    );
  });
}

async function type(value: string) {
  const input = host.querySelector("input")!;
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(400);
  });
}

const reply = (body: unknown, ok = true) =>
  Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  onSelect.mockReset();
  vi.stubGlobal("crypto", { randomUUID: () => "tok" });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("PlaceSearch", () => {
  it("shows errors.addressNotFound with a hint to move the map when nothing is found", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => reply({})),
    );
    mount("k");
    await type("Nowhere road 1");
    expect(host.textContent).toContain(en.errors.addressNotFound);
    expect(host.textContent).toContain(en.gardenWizard.moveByHand);
  });

  it("shows errors.mapUnavailable when Places fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => reply({}, false)),
    );
    mount("k");
    await type("Sodu gatve");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(en.errors.mapUnavailable);
  });

  it("shows errors.mapUnavailable without a key and never calls the network", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    mount(null);
    await type("Sodu gatve");
    expect(host.textContent).toContain(en.errors.mapUnavailable);
    expect(f).not.toHaveBeenCalled();
  });

  it("selecting a suggestion reports the place", async () => {
    const f = vi
      .fn()
      .mockImplementationOnce(() =>
        reply({
          suggestions: [
            { placePrediction: { placeId: "p1", text: { text: "Sodu g. 12, Vilnius" } } },
          ],
        }),
      )
      .mockImplementationOnce(() =>
        reply({ location: { latitude: 54.7, longitude: 25.3 }, formattedAddress: "Sodu g. 12" }),
      );
    vi.stubGlobal("fetch", f);
    mount("k");
    await type("Sodu g. 12");
    const option = host.querySelector('[role="option"]') as HTMLElement;
    expect(option).toBeTruthy();
    await act(async () => {
      option.click();
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(onSelect).toHaveBeenCalledWith({
      location: { lat: 54.7, lng: 25.3 },
      address: "Sodu g. 12",
    });
  });

  it("does not search again after a suggestion is picked and keeps the list closed", async () => {
    const f = vi
      .fn()
      .mockImplementationOnce(() =>
        reply({
          suggestions: [
            { placePrediction: { placeId: "p1", text: { text: "Sodu g. 12, Vilnius" } } },
          ],
        }),
      )
      .mockImplementationOnce(() => reply({ location: { latitude: 54.7, longitude: 25.3 } }));
    vi.stubGlobal("fetch", f);
    mount("k");
    await type("Sodu g. 12");
    await act(async () => {
      (host.querySelector('[role="option"]') as HTMLElement).click();
      await vi.advanceTimersByTimeAsync(10);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(f).toHaveBeenCalledTimes(2); // one autocomplete + one details, no re-search
    expect(host.querySelector('[role="option"]')).toBeNull();
    expect(host.querySelector("input")!.getAttribute("aria-controls")).toBeNull();
  });

  it("rapid typing sends a single request", async () => {
    const f = vi.fn(() => reply({}));
    vi.stubGlobal("fetch", f);
    mount("k");
    const input = host.querySelector("input")!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    for (const v of ["Sod", "Sodu", "Sodu g"]) {
      await act(async () => {
        set.call(input, v);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await vi.advanceTimersByTimeAsync(100);
      });
    }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("ignores a stale response that arrives after a newer one", async () => {
    const resolvers: Array<(r: Response) => void> = [];
    const f = vi.fn(() => new Promise<Response>((resolve) => resolvers.push(resolve)));
    vi.stubGlobal("fetch", f);
    mount("k");
    await type("Sodu g");
    await type("Sodu g. 12");
    expect(resolvers).toHaveLength(2);
    const ok = (text: string) =>
      ({
        ok: true,
        json: () =>
          Promise.resolve({
            suggestions: [{ placePrediction: { placeId: text, text: { text } } }],
          }),
      }) as Response;
    await act(async () => {
      resolvers[1](ok("NEW"));
      await vi.advanceTimersByTimeAsync(10);
    });
    await act(async () => {
      resolvers[0](ok("OLD"));
      await vi.advanceTimersByTimeAsync(10);
    });
    const text = host.textContent ?? "";
    expect(text).toContain("NEW");
    expect(text).not.toContain("OLD");
  });

  it("announces the result count politely and caps the input length", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        reply({
          suggestions: [
            { placePrediction: { placeId: "a", text: { text: "A" } } },
            { placePrediction: { placeId: "b", text: { text: "B" } } },
          ],
        }),
      ),
    );
    mount("k");
    await type("Sodu g");
    expect(host.querySelector('[aria-live="polite"]')?.textContent).toBe("2 suggestions");
    expect(host.querySelector("input")!.maxLength).toBe(200);
    expect(host.querySelector("input")!.getAttribute("aria-controls")).toBeTruthy();
  });

  it("search input is at least 44px tall and 16px text (class contract)", () => {
    mount("k");
    expect(host.querySelector(".h-11")).toBeTruthy();
    expect(host.querySelector("input")!.className).toContain("text-base");
  });
});

describe("messages", () => {
  it("gardenWizard and the two errors exist in both catalogs", () => {
    expect(Object.keys(lt.gardenWizard).sort()).toEqual(Object.keys(en.gardenWizard).sort());
    expect(lt.gardenWizard.resultCount).toBeTruthy();
    expect(lt.errors.addressNotFound).toBeTruthy();
    expect(lt.errors.mapUnavailable).toBeTruthy();
  });
});

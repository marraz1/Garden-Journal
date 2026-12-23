// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import lt from "../../../messages/lt.json";
import { DeleteGardenButton } from "./delete-garden-button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/actions/gardens", () => ({ deleteGarden: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("DeleteGardenButton dark contrast (#212)", () => {
  it("uses the lighter dark-mode tint so the label stays >= 4.5:1", async () => {
    await act(async () => {
      root.render(
        createElement(NextIntlClientProvider, {
          locale: "lt",
          messages: lt,
          children: createElement(DeleteGardenButton, { gardenId: "g1" }),
        }),
      );
    });
    const button = host.querySelector("button")!;
    expect(button.textContent).toBe("Ištrinti");
    // The variant's dark:bg-destructive/20 gives ~4.4:1 on the page background; /10 gives ~5.2:1.
    expect(button.className).toContain("dark:bg-destructive/10");
    expect(button.className).not.toContain("dark:bg-destructive/20");
  });
});

// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { buildConfirmItems } from "@/lib/assistant/confirmation";
import { ConfirmationCard } from "./confirmation-card";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function card(locale: "lt" | "en", status: string) {
  const items = buildConfirmItems(
    [{ action: "website_add_plant", arguments: { bedId: "b1", name: "Obelis", status } }],
    new Map([["bed:b1", "Lysvė"]]),
  );
  const pending = { id: "c1", items, forced: null, needsExpand: false, reviewable: true };
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  act(() =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "lt" ? lt : en,
        children: createElement(ConfirmationCard, { pending, onAnswer: vi.fn() }),
      }),
    ),
  );
  const text = el.textContent ?? "";
  act(() => root.unmount());
  el.remove();
  return text;
}

describe("confirmation card shows a plant's status in the app language", () => {
  it("lt and en", () => {
    expect(card("lt", "planted")).toContain("Pasodinta");
    expect(card("lt", "planned")).toContain("Suplanuota");
    expect(card("lt", "planted")).not.toContain("planted");
    expect(card("en", "planned")).toContain("Planned");
  });

  it("an unknown value is shown as typed, never hidden", () => {
    expect(card("lt", "weird")).toContain("weird");
  });
});

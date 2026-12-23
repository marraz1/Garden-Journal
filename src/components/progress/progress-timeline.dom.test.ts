// @vitest-environment jsdom
// next-intl types require `children` in the provider props.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import type { ProgressEntry } from "@/lib/queries/progress";
import { ProgressTimeline } from "./progress-timeline";

vi.mock("@/actions/progress", () => ({ deleteProgressLog: vi.fn() }));
vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    useRouter: () => ({ refresh: vi.fn() }),
    Link: (p: { href: string; children?: React.ReactNode; className?: string }) =>
      React.createElement("a", { href: p.href, className: p.className }, p.children),
  };
});
vi.mock("@/hooks/use-quick-add", () => ({
  useQuickAddDialog: () => ({ open: false, setOpen: vi.fn() }),
}));
vi.mock("./progress-form-dialog", () => ({ ProgressFormDialog: () => null }));
vi.mock("./lightbox", () => ({ Lightbox: () => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const entry = (over: Partial<ProgressEntry>): ProgressEntry => ({
  id: "e1",
  occurredAt: new Date("2026-07-01T12:00:00Z"),
  note: "n",
  metrics: null,
  authorId: "u1",
  authorName: "Ann",
  authorImage: null,
  object: null,
  bedName: null,
  plantName: null,
  photos: [],
  ...over,
});

let host: HTMLDivElement;
let root: Root;

function mount(entries: ProgressEntry[]) {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(ProgressTimeline, {
          gardenId: "g1",
          entries,
          viewerId: "u1",
          canEdit: true,
        }),
      }),
    );
  });
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("ProgressTimeline linked object", () => {
  it("shows the object as a link to its page, falling back to the kind label", () => {
    mount([
      entry({ id: "a", object: { id: "o1", name: "Morkos", kind: "bed" } }),
      entry({ id: "b", object: { id: "o2", name: null, kind: "tree" } }),
    ]);
    const links = [...host.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/objects/o1", "/objects/o2"]);
    expect(links.map((a) => a.textContent)).toEqual(["Morkos", "Tree"]);
  });

  it("still shows legacy bed and plant badges, without repeating the object's name", () => {
    mount([
      entry({ id: "a", bedName: "Greenhouse", plantName: "Tomato" }),
      entry({
        id: "b",
        bedName: "Morkos",
        object: { id: "o1", name: "Morkos", kind: "bed" },
      }),
    ]);
    const text = host.textContent ?? "";
    expect(text).toContain("Greenhouse");
    expect(text).toContain("Tomato");
    expect(text.match(/Morkos/g)).toHaveLength(1);
  });
});

describe("ProgressTimeline date display", () => {
  it("shows the Vilnius calendar date only, never a fabricated time", () => {
    // Date-only input is stored at 12:00Z, which used to render as "02:00 PM".
    mount([entry({ occurredAt: new Date("2026-12-23T12:00:00Z") })]);
    const text = host.textContent ?? "";
    expect(text).toContain("December 23, 2026");
    expect(text).not.toMatch(/\d:\d\d|AM|PM/);
  });
});

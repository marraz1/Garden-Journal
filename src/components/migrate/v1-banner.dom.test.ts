// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { v1BannerCookieName } from "@/lib/v1-migration";
import { V1BannerCard } from "./v1-banner-card";
import { V1LinkBanner } from "./v1-link-banner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({
  dismiss: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
  cookie: undefined as string | undefined,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (m.cookie === undefined ? undefined : { name: n, value: m.cookie }),
  }),
}));
vi.mock("sonner", () => ({ toast: { error: m.toastError, success: vi.fn() } }));
vi.mock("@/actions/migrate", () => ({ dismissV1Banner: m.dismiss }));
vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    useRouter: () => ({ refresh: m.refresh, push: vi.fn(), replace: vi.fn() }),
    Link: (p: { href: string; className?: string; children: React.ReactNode }) =>
      React.createElement("a", { href: p.href, className: p.className }, p.children),
  };
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  m.cookie = undefined;
  m.dismiss.mockResolvedValue({ ok: true, data: undefined });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function render(node: ReactElement | null, messages: object = en, locale = "en") {
  await act(async () => {
    root.render(createElement(NextIntlClientProvider, { locale, messages, children: node }));
  });
}
const button = (label: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(label));

describe("V1BannerCard", () => {
  it("shows the title, bed count, ONE link (to the picture flow) and Later", async () => {
    await render(createElement(V1BannerCard, { gardenId: "g1", bedCount: 8 }));
    expect(host.textContent).toContain("New: plan on a picture");
    expect(host.textContent).toContain("8 beds");
    // The old map link is gone (IMG-11): the picture is the only way to link.
    const links = [...host.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/plan/link/image"]);
    expect(links.map((a) => a.textContent)).toEqual(["Link using a picture"]);
    expect(button("Later")).toBeTruthy();
  });
  it("speaks Lithuanian with the design wording", async () => {
    await render(createElement(V1BannerCard, { gardenId: "g1", bedCount: 8 }), lt, "lt");
    expect(host.textContent).toContain("Naujiena: planas paveikslėlyje");
    expect(host.textContent).toContain("8 lysvės bus perkeltos");
    expect(host.querySelector("a")?.textContent).toBe("Susieti naudojant paveikslėlį");
    expect(button("Vėliau")).toBeTruthy();
  });
  it("Later calls the action for this garden, hides the card and refreshes", async () => {
    await render(createElement(V1BannerCard, { gardenId: "g1", bedCount: 8 }));
    await act(async () => {
      button("Later")!.click();
    });
    expect(m.dismiss).toHaveBeenCalledWith("g1");
    expect(host.textContent).toBe("");
    expect(m.refresh).toHaveBeenCalled();
  });
  it("keeps the card and reports the error when dismissing fails", async () => {
    m.dismiss.mockResolvedValue({ ok: false, error: "generic" });
    await render(createElement(V1BannerCard, { gardenId: "g1", bedCount: 8 }));
    await act(async () => {
      button("Later")!.click();
    });
    expect(host.textContent).toContain("New: plan on a picture");
    expect(m.toastError).toHaveBeenCalledWith(en.errors.generic);
  });
  it("uses 44px touch targets", async () => {
    await render(createElement(V1BannerCard, { gardenId: "g1", bedCount: 1 }));
    for (const el of host.querySelectorAll("a, button")) expect(el.className).toContain("min-h-11");
  });
  it("stacks the buttons on narrow phones and lets long Lithuanian labels wrap (#212)", async () => {
    await render(createElement(V1BannerCard, { gardenId: "g1", bedCount: 8 }), lt, "lt");
    const row = host.querySelector("a")!.parentElement!;
    // Column by default, side by side only from 30rem: nothing can overflow at 320/375 px.
    expect(row.className).toContain("flex-col");
    expect(row.className).toContain("min-[30rem]:flex-row");
    for (const el of host.querySelectorAll("a, button")) {
      expect(el.className).toContain("whitespace-normal");
      expect(el.className).not.toMatch(/(^|\s)h-11(\s|$)/); // fixed height would clip a wrapped label
    }
  });
});

describe("V1LinkBanner (server gate)", () => {
  const gate = (role: "owner" | "editor" | "viewer", userId = "u1") =>
    V1LinkBanner({ gardenId: "g1", userId, role, bedCount: 8 });

  it("renders the card for the owner", async () => {
    const el = await gate("owner");
    expect(el).not.toBeNull();
    expect(el!.props).toMatchObject({ gardenId: "g1", bedCount: 8 });
  });
  it("never renders for editors or viewers", async () => {
    expect(await gate("editor")).toBeNull();
    expect(await gate("viewer")).toBeNull();
  });
  it("hides after Later for the same user", async () => {
    m.cookie = "u1";
    expect(await gate("owner", "u1")).toBeNull();
  });
  it("still shows for a different user on the same browser", async () => {
    m.cookie = "someone-else";
    expect(await gate("owner", "u1")).not.toBeNull();
  });
  it("reads the per-garden cookie", async () => {
    const seen: string[] = [];
    const headers = await import("next/headers");
    const spy = vi.spyOn(headers, "cookies");
    spy.mockResolvedValueOnce({
      get: (n: string) => {
        seen.push(n);
        return undefined;
      },
    } as never);
    await gate("owner");
    expect(seen).toEqual([v1BannerCookieName("g1")]);
  });
});

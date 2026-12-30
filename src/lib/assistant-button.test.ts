// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import lt from "../../messages/lt.json";
import { ASSISTANT_WINDOW_ATTR, hasOpenDialog, isAssistantButtonVisible } from "./assistant-button";

const base = { hasActiveGarden: true, dialogOpen: false, planEditing: false };

describe("isAssistantButtonVisible", () => {
  it("shows with an active garden and nothing else going on", () => {
    expect(isAssistantButtonVisible(base)).toBe(true);
  });
  it("hides without an active garden", () => {
    expect(isAssistantButtonVisible({ ...base, hasActiveGarden: false })).toBe(false);
  });
  it("hides while a dialog is open", () => {
    expect(isAssistantButtonVisible({ ...base, dialogOpen: true })).toBe(false);
  });
  it("hides while marking or drawing on the plan", () => {
    expect(isAssistantButtonVisible({ ...base, planEditing: true })).toBe(false);
  });
});

describe("hasOpenDialog", () => {
  const html = (s: string) => {
    document.body.innerHTML = s;
    return document;
  };
  it("is false with no dialog", () => {
    expect(hasOpenDialog(html("<main></main>"))).toBe(false);
  });
  it("sees open dialogs and alert dialogs", () => {
    expect(hasOpenDialog(html('<div role="dialog" data-state="open"></div>'))).toBe(true);
    expect(hasOpenDialog(html('<div role="alertdialog" data-state="open"></div>'))).toBe(true);
    expect(hasOpenDialog(html('<div role="dialog"></div>'))).toBe(true);
  });
  it("ignores a dialog that is closing", () => {
    expect(hasOpenDialog(html('<div role="dialog" data-state="closed"></div>'))).toBe(false);
  });
  it("ignores the assistant's own window", () => {
    expect(hasOpenDialog(html(`<div role="dialog" ${ASSISTANT_WINDOW_ATTR}></div>`))).toBe(false);
  });
});

describe("assistant copy", () => {
  it("has the same keys in lt and en", () => {
    expect(Object.keys(lt.assistant).sort()).toEqual(Object.keys(en.assistant).sort());
    expect(lt.assistant.open).not.toBe(en.assistant.open);
  });
});

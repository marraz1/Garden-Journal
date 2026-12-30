import { describe, expect, it } from "vitest";
import { ASSISTANT_DESKTOP_QUERY, assistantWindowMode, sheetBox } from "./assistant-window";

describe("assistantWindowMode", () => {
  it("is a modal sheet on a phone and a floating window on the web", () => {
    expect(assistantWindowMode(false)).toBe("sheet");
    expect(assistantWindowMode(true)).toBe("floating");
  });
  it("breaks at 768px", () => {
    expect(ASSISTANT_DESKTOP_QUERY).toBe("(min-width: 768px)");
  });
});

describe("sheetBox", () => {
  it("covers almost the whole screen when the keyboard is closed", () => {
    expect(sheetBox({ height: 800, offsetTop: 0 })).toEqual({ top: 24, height: 776 });
  });
  it("ends exactly at the bottom of the visual viewport with the keyboard open", () => {
    const box = sheetBox({ height: 420, offsetTop: 0 });
    expect(box.top + box.height).toBe(420);
    expect(box.top).toBe(0);
  });
  it("follows the visual viewport when iOS scrolls it", () => {
    const box = sheetBox({ height: 400, offsetTop: 120 });
    expect(box.top + box.height).toBe(520);
  });
  it("never returns a negative height", () => {
    expect(sheetBox({ height: -5, offsetTop: 0 }).height).toBe(0);
  });
});

describe("assistant window copy", () => {
  it("has every window string in lt and en, translated", async () => {
    const [lt, en] = await Promise.all([
      import("../../messages/lt.json"),
      import("../../messages/en.json"),
    ]);
    const keys = [
      "windowTitle",
      "newChat",
      "windowSettings",
      "windowClose",
      "messageLabel",
      "send",
      "retry",
      "loadError",
      "loading",
    ] as const;
    for (const k of keys) {
      expect(lt.assistant[k]).toBeTruthy();
      expect(en.assistant[k]).toBeTruthy();
    }
    expect(lt.assistant.newChat).not.toBe(en.assistant.newChat);
    expect(Object.keys(lt.assistant).sort()).toEqual(Object.keys(en.assistant).sort());
  });
});

// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
// #146 / #190: hook-level guards of useDrawShape that the UI makes unreachable
// (Save disables the form and Cancel while it runs), so only the hook can pin them.
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";

const createObject = vi.fn();
vi.mock("@/actions/objects", () => ({ createObject: (...a: unknown[]) => createObject(...a) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

import { useDrawShape } from "./use-draw-shape";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Hook = ReturnType<typeof useDrawShape>;
let host: HTMLDivElement;
let root: Root;
let hook: Hook;
const onSaved = vi.fn();
const onFinished = vi.fn();
const getStart = () => ({ centre: [0, 0] as const, pxPerM: 20 });

function Probe() {
  const h = useDrawShape({
    gardenId: "g1",
    active: true,
    kind: "bed",
    getStart,
    onSaved,
    onFinished,
  });
  useEffect(() => {
    hook = h;
  });
  return null;
}

/** A createObject the test settles by hand, so the save stays "running". */
function deferredSave() {
  let settle!: (v: unknown) => void;
  createObject.mockImplementationOnce(() => new Promise((r) => (settle = r)));
  return (id: string) => settle({ ok: true, data: { id } });
}

beforeEach(async () => {
  // Unmounting a changed draft saves it (leave-save); give that call a result.
  createObject.mockReset().mockResolvedValue({ ok: true, data: { id: "left" } });
  onSaved.mockReset();
  onFinished.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(Probe),
      }),
    ),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("useDrawShape while a save is running", () => {
  it("starts with an editable draft (control for the frozen tests)", async () => {
    await act(async () => hook.setName("Roses"));
    expect(hook.draft?.name).toBe("Roses");
  });

  it("freezes the draft: edits during the save are ignored and the saved input is the confirmed one (M9)", async () => {
    await act(async () => hook.setName("Roses"));
    const finishSave = deferredSave();
    let saving!: Promise<void>;
    await act(async () => {
      saving = hook.save();
    });
    expect(hook.busy).toBe("saving");

    await act(async () => hook.setName("Tulips"));
    await act(async () => hook.setSide("w", 9));
    await act(async () => hook.stepSide("h", 1));
    await act(async () => hook.undo());
    expect(hook.draft?.name).toBe("Roses");
    expect(createObject).toHaveBeenCalledTimes(1);
    expect(createObject.mock.calls[0][1]).toMatchObject({ kind: "bed", name: "Roses" });
    const frozen = hook.draft;

    await act(async () => {
      finishSave("o1");
      await saving;
    });
    expect(hook.draft).toBe(frozen);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it("a failed save thaws the draft: edits work again and Save retries", async () => {
    await act(async () => hook.setName("Roses"));
    createObject.mockResolvedValueOnce({ ok: false, error: "objectInvalid" });
    await act(async () => {
      await hook.save();
    });
    expect(hook.error).toBe("objectInvalid");
    await act(async () => hook.setName("Tulips"));
    expect(hook.draft?.name).toBe("Tulips");
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("Cancel is refused while the save runs: the session is not ended and the save still lands (M11)", async () => {
    const finishSave = deferredSave();
    let saving!: Promise<void>;
    await act(async () => {
      saving = hook.save();
    });
    await act(async () => hook.cancel());
    expect(onFinished).not.toHaveBeenCalled();
    expect(hook.draft).not.toBeNull();

    await act(async () => {
      finishSave("o1");
      await saving;
    });
    expect(createObject).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledTimes(1); // by Save, not by Cancel
  });

  it("Cancel with no save running ends the session and creates nothing", async () => {
    await act(async () => hook.setName("Roses"));
    await act(async () => hook.cancel());
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(createObject).not.toHaveBeenCalled();
  });

  it("a second Save while one runs does not send a second create (single flight)", async () => {
    const finishSave = deferredSave();
    let first!: Promise<void>;
    let second!: Promise<void>;
    await act(async () => {
      first = hook.save();
      second = hook.save();
    });
    await act(async () => {
      finishSave("o1");
      await Promise.all([first, second]);
    });
    expect(createObject).toHaveBeenCalledTimes(1);
  });
});

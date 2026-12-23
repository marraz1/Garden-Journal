import { describe, expect, it } from "vitest";
import { WIZARD_PANEL, WIZARD_ROOT, WIZARD_SCROLLER } from "./wizard-layout";

describe("wizard layout (#219)", () => {
  it("sizes the step from the measured tab bar and cancels the shell's bottom padding", () => {
    expect(WIZARD_ROOT).toContain("h-[calc(100dvh-6rem-var(--bottom-nav-h,4.75rem))]");
    expect(WIZARD_ROOT).toContain("-mb-28");
    expect(WIZARD_ROOT).toContain("md:-mb-10");
    expect(WIZARD_ROOT).not.toMatch(/min-h-\[/);
  });
  it("gives the sideways panel room for the toggle and input and a tighter gap", () => {
    expect(WIZARD_PANEL).toContain("landscape-short:w-[26rem]");
    expect(WIZARD_SCROLLER).toContain("landscape-short:gap-2");
  });
});

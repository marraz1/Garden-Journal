import { describe, expect, it } from "vitest";
import { formatCareDate } from "./format";

describe("formatCareDate", () => {
  it("uses the full Lithuanian month name", () => {
    expect(formatCareDate("2027-05-10", "lt")).toMatch(/gegužės/);
    expect(formatCareDate("2027-05-10", "lt")).not.toMatch(/05-10/);
  });
  it("keeps the short English month", () => {
    expect(formatCareDate("2027-05-10", "en")).toBe("May 10");
  });
});

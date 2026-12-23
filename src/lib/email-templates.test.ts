import { describe, expect, it } from "vitest";
import { passwordResetEmail, resolveEmailLocale } from "./email-templates";

const url = "https://example.test/reset-password/tok";

describe("passwordResetEmail", () => {
  it("renders Lithuanian for lt", () => {
    const m = passwordResetEmail(url, "lt");
    expect(m.locale).toBe("lt");
    expect(m.subject).toBe("Sodo žurnalo slaptažodžio keitimas");
    expect(m.senderName).toBe("Sodo žurnalas");
    expect(m.html).toContain('<html lang="lt">');
    expect(m.text).toContain(url);
  });

  it("renders English for en", () => {
    const m = passwordResetEmail(url, "en");
    expect(m.locale).toBe("en");
    expect(m.subject).toBe("Reset your Garden Journal password");
    expect(m.senderName).toBe("Garden Journal");
    expect(m.html).toContain('<html lang="en">');
    expect(m.html).toContain(url);
  });

  it.each(["fr", "", "EN", '"><script>', undefined, null, 42])(
    "falls back to the default locale for %j",
    (bad) => {
      const m = passwordResetEmail(url, bad);
      expect(m.locale).toBe("lt");
      expect(m.html).toContain('<html lang="lt">');
      expect(m.subject).toBe("Sodo žurnalo slaptažodžio keitimas");
    },
  );

  it("resolveEmailLocale only returns supported locales", () => {
    expect(resolveEmailLocale("en")).toBe("en");
    expect(resolveEmailLocale("de")).toBe("lt");
  });
});

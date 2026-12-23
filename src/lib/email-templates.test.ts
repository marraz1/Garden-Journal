import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import lt from "../../messages/lt.json";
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

  describe.each([
    ["lt", lt.email],
    ["en", en.email],
  ] as const)("content parts (%s)", (locale, c) => {
    const m = passwordResetEmail(url, locale);

    it("text contains heading, body (with expiry), link and ignore notice in order", () => {
      expect(m.text).toBe(
        `${c.passwordResetHeading}\n\n${c.passwordResetBody}\n\n${url}\n\n${c.passwordResetIgnore}`,
      );
    });

    it("html contains heading, body, button label linking to the url, ignore notice", () => {
      expect(m.html).toContain(`<h1`);
      expect(m.html).toContain(`>${c.passwordResetHeading}</h1>`);
      expect(m.html).toContain(`>${c.passwordResetBody}</p>`);
      expect(m.html).toContain(`href="${url}"`);
      expect(m.html).toContain(`>${c.passwordResetButton}</a>`);
      expect(m.html).toContain(`>${c.passwordResetIgnore}</p>`);
    });

    it("states the expiry in the body", () => {
      expect(c.passwordResetBody).toMatch(/1/);
      expect(m.text).toContain(c.passwordResetBody);
      expect(m.html).toContain(c.passwordResetBody);
    });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const send = vi.fn();
vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

import { buildFromHeader, sendEmail } from "./email";

describe("buildFromHeader", () => {
  it("quotes a plain name", () => {
    expect(buildFromHeader("Garden Journal")).toBe('"Garden Journal" <onboarding@resend.dev>');
  });

  it("keeps non-ASCII names intact", () => {
    expect(buildFromHeader("Sodo žurnalas")).toBe('"Sodo žurnalas" <onboarding@resend.dev>');
  });

  it("escapes quotes and backslashes and neutralises , < >", () => {
    const h = buildFromHeader('A, "B" \\ <evil@x.test>');
    expect(h).toBe('"A, \\"B\\" \\\\ <evil@x.test>" <onboarding@resend.dev>');
  });

  it("cannot be broken out of by a trailing backslash", () => {
    expect(buildFromHeader("x\\")).toBe('"x\\\\" <onboarding@resend.dev>');
  });

  it("folds CR/LF so no extra header can be injected", () => {
    const h = buildFromHeader("a\r\nBcc: x@y.test");
    expect(h).not.toMatch(/[\r\n]/);
  });

  it("falls back to the default name when missing or blank", () => {
    expect(buildFromHeader()).toBe('"Garden Journal" <onboarding@resend.dev>');
    expect(buildFromHeader("  ")).toBe('"Garden Journal" <onboarding@resend.dev>');
  });
});

describe("sendEmail", () => {
  const msg = {
    to: "user@example.test",
    subject: "Subj",
    html: "<p>h</p>",
    text: "https://example.test/reset-password/SECRET",
  };

  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "");
    send.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("does not log the body or recipient in production when no API key", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sendEmail(msg)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain("skipped");
    expect(logged).not.toContain("SECRET");
    expect(logged).not.toContain(msg.to);
    expect(logged).not.toContain(msg.subject);
    expect(send).not.toHaveBeenCalled();
  });

  it("logs the link outside production when no API key", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sendEmail(msg)).toBe(false);
    expect(warn.mock.calls.flat().join(" ")).toContain("SECRET");
  });

  it("sends with the quoted From header when a key is set", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    send.mockResolvedValue({ error: null });
    expect(await sendEmail({ ...msg, senderName: 'A, "B"' })).toBe(true);
    expect(send.mock.calls[0][0].from).toBe('"A, \\"B\\"" <onboarding@resend.dev>');
  });

  it("returns false when the provider reports an error", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.spyOn(console, "error").mockImplementation(() => {});
    send.mockResolvedValue({ error: { message: "x" } });
    expect(await sendEmail(msg)).toBe(false);
  });
});

describe("sendEmail failure logging", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("logs no recipient address when Resend returns an error", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key-not-real");
    send.mockResolvedValue({
      error: {
        name: "validation_error",
        statusCode: 422,
        message: "The to address victim@example.com is invalid",
      },
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sent = await sendEmail({
      to: "victim@example.com",
      subject: "s",
      html: "h",
      text: "t",
    });
    expect(sent).toBe(false);
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain("validation_error");
    expect(logged).toContain("422");
    expect(logged).not.toContain("victim@example.com");
  });
});

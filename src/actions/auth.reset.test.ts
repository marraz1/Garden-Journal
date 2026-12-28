import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "u1", passwordHash: "hash" } as { id: string; passwordHash: string | null } | null,
  inserts: 0,
  sendEmail: vi.fn(async () => undefined),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ signIn: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: h.sendEmail }));
vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => (h.user ? [h.user] : []) }) }),
    }),
    insert: () => ({
      values: async () => {
        h.inserts++;
      },
    }),
  },
}));

import { requestPasswordReset } from "./auth";

describe("requestPasswordReset base URL", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    h.user = { id: "u1", passwordHash: "hash" };
    h.inserts = 0;
    h.sendEmail.mockClear();
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    errorSpy.mockRestore();
  });

  it("emails a link built from the configured URL", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://garden.example.com/");
    const result = await requestPasswordReset({ email: "a@example.com" }, "en");
    expect(result.ok).toBe(true);
    expect(h.sendEmail).toHaveBeenCalledOnce();
    const args = h.sendEmail.mock.calls[0] as unknown as [{ text: string }];
    expect(args[0].text).toContain("https://garden.example.com/en/reset-password/");
  });

  it("sends nothing in production without a trustworthy URL, yet still reports success", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    const result = await requestPasswordReset({ email: "a@example.com" }, "en");
    expect(result.ok).toBe(true);
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.inserts).toBe(0);
    expect(errorSpy).toHaveBeenCalledOnce();
    expect(String(errorSpy.mock.calls[0][0])).not.toContain("a@example.com");
  });

  it("answers identically for an unknown address", async () => {
    vi.stubEnv("NODE_ENV", "production");
    h.user = null;
    const result = await requestPasswordReset({ email: "nobody@example.com" }, "en");
    expect(result.ok).toBe(true);
    expect(h.sendEmail).not.toHaveBeenCalled();
  });
});

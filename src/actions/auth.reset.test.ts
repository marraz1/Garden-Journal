import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "u1", passwordHash: "hash" } as { id: string; passwordHash: string | null } | null,
  inserts: 0,
  recent: 0,
  calls: [] as string[],
  pending: [] as Promise<unknown>[],
  sendEmail: vi.fn(async () => undefined),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ signIn: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: h.sendEmail }));
// Runs the callback right away like the real runtime would after the response;
// the promise is kept so tests can await completion explicitly.
vi.mock("next/server", () => ({
  after: (fn: () => Promise<unknown>) => {
    h.pending.push(Promise.resolve().then(fn));
  },
}));
function makeDb() {
  const select = (cols?: Record<string, unknown>) => ({
    from: () => ({
      where: () =>
        cols && "n" in cols
          ? Promise.resolve([{ n: h.recent }])
          : { limit: async () => (h.user ? [h.user] : []) },
    }),
  });
  const tx = {
    select,
    execute: async (query: unknown) => {
      h.calls.push(`lock:${JSON.stringify(query)}`);
    },
    insert: () => ({
      values: async () => {
        h.calls.push("insert");
        h.inserts++;
      },
    }),
  };
  return {
    select,
    transaction: async (fn: (t: typeof tx) => Promise<unknown>) => {
      h.calls.push("begin");
      const r = await fn(tx);
      h.calls.push("commit");
      return r;
    },
  };
}
vi.mock("@/db", () => ({ db: makeDb() }));

import { requestPasswordReset } from "./auth";

const settle = () => Promise.all(h.pending.splice(0));

describe("requestPasswordReset base URL", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    h.user = { id: "u1", passwordHash: "hash" };
    h.inserts = 0;
    h.recent = 0;
    h.calls = [];
    h.pending = [];
    h.sendEmail.mockReset();
    h.sendEmail.mockImplementation(async () => undefined);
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
    await settle();
    expect(h.sendEmail).toHaveBeenCalledOnce();
    const args = h.sendEmail.mock.calls[0] as unknown as [{ text: string }];
    expect(args[0].text).toContain("https://garden.example.com/en/reset-password/");
  });

  it("sends nothing in production without a trustworthy URL, yet still reports success", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    const result = await requestPasswordReset({ email: "a@example.com" }, "en");
    expect(result.ok).toBe(true);
    await settle();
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
    await settle();
    expect(h.sendEmail).not.toHaveBeenCalled();
  });
});

describe("requestPasswordReset timing, cap and failure isolation", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    h.user = { id: "u1", passwordHash: "hash" };
    h.inserts = 0;
    h.recent = 0;
    h.calls = [];
    h.pending = [];
    h.sendEmail.mockReset();
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://garden.example.com");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    errorSpy.mockRestore();
  });

  async function timed(email: string) {
    const start = performance.now();
    const result = await requestPasswordReset({ email }, "en");
    return { result, ms: performance.now() - start };
  }

  it("returns before a slow send completes, with no gap between known and unknown", async () => {
    h.sendEmail.mockImplementation(() => new Promise((r) => setTimeout(r, 400)));

    const known = await timed("a@example.com");
    h.user = null;
    const unknown = await timed("nobody@example.com");

    expect(known.ms).toBeLessThan(100);
    expect(unknown.ms).toBeLessThan(100);
    expect(Math.abs(known.ms - unknown.ms)).toBeLessThan(100);
    await settle();
    expect(h.sendEmail).toHaveBeenCalledOnce();
  });

  it("serialises byte-identical responses for known, unknown, passwordless and capped", async () => {
    const bodies: string[] = [];
    bodies.push(JSON.stringify(await requestPasswordReset({ email: "a@example.com" }, "en")));
    h.user = null;
    bodies.push(JSON.stringify(await requestPasswordReset({ email: "b@example.com" }, "en")));
    h.user = { id: "u2", passwordHash: null };
    bodies.push(JSON.stringify(await requestPasswordReset({ email: "c@example.com" }, "en")));
    h.user = { id: "u1", passwordHash: "hash" };
    h.recent = 3;
    bodies.push(JSON.stringify(await requestPasswordReset({ email: "a@example.com" }, "en")));
    await settle();
    expect(new Set(bodies).size).toBe(1);
  });

  it("stops issuing links once the per-hour cap is reached, without changing the response", async () => {
    h.recent = 2;
    await requestPasswordReset({ email: "a@example.com" }, "en");
    await settle();
    expect(h.inserts).toBe(1);

    h.recent = 3;
    const capped = await requestPasswordReset({ email: "a@example.com" }, "en");
    await settle();
    expect(capped).toEqual({ ok: true, data: undefined });
    expect(h.inserts).toBe(1);
    expect(h.sendEmail).toHaveBeenCalledOnce();
  });

  it("takes a per-user advisory lock before counting, inserts in the same transaction, sends after commit", async () => {
    h.sendEmail.mockImplementation(async () => {
      h.calls.push("send");
    });
    await requestPasswordReset({ email: "a@example.com" }, "en");
    await settle();
    expect(h.calls[0]).toBe("begin");
    expect(h.calls[1]).toContain("pg_advisory_xact_lock");
    expect(h.calls.slice(2)).toEqual(["insert", "commit", "send"]);
  });

  it("sends no email when the transaction inserted nothing (capped)", async () => {
    h.recent = 3;
    await requestPasswordReset({ email: "a@example.com" }, "en");
    await settle();
    expect(h.calls).not.toContain("insert");
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("keeps a failing send out of the response and out of the logs", async () => {
    h.sendEmail.mockRejectedValue(new Error("boom for a@example.com token=secret"));
    const result = await requestPasswordReset({ email: "a@example.com" }, "en");
    expect(result).toEqual({ ok: true, data: undefined });
    await settle();
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(errorSpy).toHaveBeenCalled();
    expect(logged).not.toContain("a@example.com");
    expect(logged).not.toContain("secret");
  });
});

/**
 * DB-backed concurrency check for the reset-link cap (#267): 20 parallel
 * requests for one address must leave at most 3 token rows and send at most
 * 3 emails.
 *
 * NOT part of `npm test`: runs only with RUN_DB_TESTS=1 and a DATABASE_URL on the Neon DEV branch
 * (host contains `ep-round-dawn`). Uses one synthetic, tagged user and deletes it (tokens cascade).
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/auth.reset.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => ({
  sent: 0,
  pending: [] as Promise<unknown>[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ signIn: vi.fn() }));
vi.mock("@/lib/email", () => ({
  sendEmail: async () => {
    h.sent++;
  },
}));
vi.mock("next/server", () => ({
  after: (fn: () => Promise<unknown>) => {
    h.pending.push(Promise.resolve().then(fn));
  },
}));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
const TAG = `qa267${Date.now().toString(36)}`;

describe.skipIf(!enabled)("reset-link cap under concurrency (dev branch)", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let request: typeof import("./auth").requestPasswordReset;
  let userId = "";
  const email = `${TAG}@example.invalid`;

  beforeAll(async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://garden.example.com");
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    ({ requestPasswordReset: request } = await import("./auth"));
    const [u] = await db
      .insert(S.users)
      .values({ email, name: TAG, passwordHash: "x" })
      .returning({ id: S.users.id });
    userId = u.id;
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    if (userId) await db.delete(S.users).where(eq(S.users.id, userId));
    const left = await db.select().from(S.users).where(eq(S.users.email, email));
    expect(left).toHaveLength(0);
  }, 60_000);

  it("creates at most 3 tokens and sends at most 3 emails for 20 parallel requests", async () => {
    await Promise.all(Array.from({ length: 20 }, () => request({ email }, "en")));
    await Promise.all(h.pending.splice(0));
    const rows = await db
      .select()
      .from(S.passwordResetTokens)
      .where(eq(S.passwordResetTokens.userId, userId));
    expect(rows.length).toBeLessThanOrEqual(3);
    expect(rows.length).toBe(3);
    expect(h.sent).toBe(rows.length);
  }, 120_000);
});

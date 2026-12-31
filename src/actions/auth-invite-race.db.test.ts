/**
 * DB-backed concurrency checks (#272): 10 parallel invite redemptions with
 * maxUses=1 admit exactly one, expired/revoked invites are rejected, and of two
 * concurrent reset redemptions exactly one succeeds.
 *
 * NOT part of `npm test`: runs only with RUN_DB_TESTS=1 and a DATABASE_URL on the Neon DEV branch
 * (host contains `ep-round-dawn`). Uses prefixed synthetic rows and removes them (cascades).
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/auth-invite-race.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, like } from "drizzle-orm";

const h = vi.hoisted(() => ({ current: "" }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ signIn: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn(), get: vi.fn() }) }));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireUser: async () => ({ id: h.current }),
    requireGardenAccess: vi.fn(),
  };
});

const enabled =
  process.env.RUN_DB_TESTS === "1" && (process.env.DATABASE_URL ?? "").includes("ep-round-dawn");
const TAG = `qa272${Date.now().toString(36)}`;

describe.skipIf(!enabled)("invite + reset redemption races (dev branch)", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let redeem: typeof import("./invites").redeemInvite;
  let reset: typeof import("./auth").resetPassword;
  let hashResetToken: typeof import("@/lib/passwords").hashResetToken;
  let gardenId = "";
  let ownerId = "";
  const userIds: string[] = [];

  async function makeInvite(
    over: Partial<typeof import("@/db/schema").gardenInvites.$inferInsert>,
  ) {
    const token = `${TAG}-${Math.random().toString(36).slice(2)}`;
    await db.insert(S.gardenInvites).values({
      gardenId,
      token,
      createdBy: ownerId,
      expiresAt: new Date(Date.now() + 3_600_000),
      maxUses: 1,
      ...over,
    });
    return token;
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    ({ redeemInvite: redeem } = await import("./invites"));
    ({ resetPassword: reset } = await import("./auth"));
    ({ hashResetToken } = await import("@/lib/passwords"));
    for (let i = 0; i < 12; i++) {
      const [u] = await db
        .insert(S.users)
        .values({ email: `${TAG}-${i}@example.invalid`, name: TAG, passwordHash: "x" })
        .returning({ id: S.users.id });
      userIds.push(u.id);
    }
    ownerId = userIds[0];
    const [g] = await db
      .insert(S.gardens)
      .values({ ownerId, name: `${TAG}-garden` })
      .returning({ id: S.gardens.id });
    gardenId = g.id;
  }, 120_000);

  afterAll(async () => {
    if (!db) return;
    await db.delete(S.users).where(like(S.users.email, `${TAG}-%`));
    const left = await db
      .select()
      .from(S.users)
      .where(like(S.users.email, `${TAG}-%`));
    const leftG = await db
      .select()
      .from(S.gardens)
      .where(like(S.gardens.name, `${TAG}-%`));
    expect(left.length + leftG.length).toBe(0);
  }, 120_000);

  it("admits exactly one of 10 parallel redemptions when maxUses=1", async () => {
    const token = await makeInvite({});
    const results = await Promise.all(
      userIds.slice(1, 11).map((id) => {
        // requireUser reads h.current synchronously at call start, so serialise the
        // identity hand-off but not the DB work.
        h.current = id;
        return redeem(token);
      }),
    );
    const okCount = results.filter((r) => r.ok).length;
    expect(okCount).toBe(1);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.error === "inviteUsedUp")).toBe(
      true,
    );
    const [inv] = await db.select().from(S.gardenInvites).where(eq(S.gardenInvites.token, token));
    expect(inv.useCount).toBe(1);
  }, 120_000);

  it("rejects expired and revoked invites with unchanged codes", async () => {
    const expired = await makeInvite({ expiresAt: new Date(Date.now() - 1000), maxUses: 5 });
    const revoked = await makeInvite({ revokedAt: new Date(), maxUses: 5 });
    h.current = userIds[11];
    expect(await redeem(expired)).toMatchObject({ ok: false, error: "inviteExpired" });
    expect(await redeem(revoked)).toMatchObject({ ok: false, error: "inviteInvalid" });
    expect(await redeem("nope-" + TAG)).toMatchObject({ ok: false, error: "inviteInvalid" });
  }, 60_000);

  it("does not spend a use when the user is already a member", async () => {
    const token = await makeInvite({ maxUses: 3 });
    h.current = userIds[1]; // joined in the first test
    const r = await redeem(token);
    expect(r).toMatchObject({ ok: true, data: { alreadyMember: true } });
    const [inv] = await db.select().from(S.gardenInvites).where(eq(S.gardenInvites.token, token));
    expect(inv.useCount).toBe(0);
  }, 60_000);

  it("lets exactly one of two concurrent reset redemptions succeed", async () => {
    const raw = `${TAG}-reset-token`;
    await db.insert(S.passwordResetTokens).values({
      userId: userIds[5],
      tokenHash: hashResetToken(raw),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const results = await Promise.all([
      reset({ token: raw, password: "Correct-Horse-Battery-9" }),
      reset({ token: raw, password: "Another-Strong-Pass-77" }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ error: "resetLinkInvalid" });
  }, 60_000);
});

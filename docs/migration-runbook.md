# Runbook: migration applied, build failed

`vercel.json` runs `npm run db:migrate` before `next build` on production
deploys. If the migration succeeded and the build then failed, the database is
ahead of the live code. The previous deployment keeps serving traffic (Vercel
does not promote a failed build), but it now runs against the new schema.

Never run these steps against the wrong branch: confirm `DATABASE_URL` points
where you think before doing anything, and never print it.

## 1. Assess (a few minutes)

- Was the migration additive (new nullable column, new table, new index)? Then
  the live code is fine. Nothing is broken; fix the build and deploy again
  (roll forward).
- Did it drop, rename, retype or tighten something the live code uses? Check
  the Vercel runtime logs for errors from the live deployment. If users are
  affected, treat as an incident.

## 2. Choose

**Roll forward (default).** Fix the build failure in a new commit, merge, and
let the next deploy go. Drizzle records the migration as applied, so it will
not run twice. Preferred whenever the migration was additive.

**Revert the schema.** Only when the live code is broken by the new schema and
a fix is not quick:

1. Write a new migration that undoes the change (`npm run db:generate` after
   restoring the old shape in `src/db/schema.ts`). Do not edit or delete the
   applied migration file, and do not edit the `drizzle.__drizzle_migrations`
   table by hand.
2. If data was dropped, restore it from a Neon point-in-time restore on a
   **new branch** first, then copy back what is needed. Do not restore over the
   production branch without the owner's go-ahead.
3. Review the new migration like any other; merge and deploy.

Redeploying the previous Vercel deployment (instant rollback) fixes code, not
schema. It only helps if the old code works with the new schema.

## 3. Afterwards

Note what happened, and if the migration was not backward compatible, split it
per the README rule ("additive first, drops later").

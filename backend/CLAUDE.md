# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Backend-specific notes. Commands, env vars, routing layout, the Prisma client location, and the auth design are in the root `../CLAUDE.md` — not repeated here.

## Tooling gotchas

- `tsconfig.json` sets `noEmit: true` (required by `allowImportingTsExtensions`), so `tsc` in `pnpm build` is **type-check only**. Nothing is ever written to `dist/`, so there is no `start` script: Vercel's Express zero-config detection compiles `src/app.ts` (its `export default app`) itself, and `server.ts`'s `app.listen` only runs locally. The only part of `build` that produces output is `prisma:bundle`, which writes `generated/prisma/client.js`. Use `pnpm dev` locally, and `npx tsc -p .` for a standalone type-check.
- `pnpm lint` runs `typescript-eslint`'s `recommendedTypeChecked` (flat config in `eslint.config.js`). It passes clean; unused args/vars are allowed only with a `_` prefix (needed for Express's 4-arg error handler).
- New dependencies that need install scripts (e.g. Prisma, esbuild) must be listed under `onlyBuiltDependencies` in `pnpm-workspace.yaml`, or pnpm 10 skips their scripts.
- Vercel (`@vercel/node`) type-checks again with its own language service, which resolves modules without an ESM mode, so it can fail even when local `tsc` passes. A package whose `exports` has no `types` condition (e.g. `helmet`) resolves to its `.d.cts`, and a default import then types as the whole CJS namespace (TS2349). `app.ts` casts `helmet` for this reason.
- Express 5 types `req.params` loosely, so controllers wrap values in `String(req.params['id'])`.

## Controller conventions

Each handler is `async (req, res): Promise<void>` with no `try/catch`: Express 5 forwards a rejected promise to `errorHandler` on its own. Add a `try/catch` only when the `catch` does real work. The Unsplash handlers do this: they turn a `TimeoutError` into 504 via `handleFetchError`, so they keep `next` and their `try/catch`. For early exits, write `res.status(...).json(...)` followed by a bare `return;`. Never `return res...`, because the return type is `void`.

- **Validation:** `Schema.safeParse(req.body)`. On failure, return a fixed, human-readable `{ error }` string, not the Zod issues.
- **Ownership:** routes that take `:id` load the collection with `findOwnedCollection(id, req.userId)` (a `findFirst` on `{ id, userId }`) and call `sendCollectionNotFound(res)` on `null`. That gives **404 `Collection not found`** both when the row is missing and when another user owns it (so ownership isn't leaked; never 403). `getCollection` uses the same `where` inline because it also needs `_count`.
- **Uniqueness:** don't check before inserting. Call `create` directly and catch the unique violation with `isUniqueViolation(err)` from `lib/prisma.ts` (Prisma `P2002`), then send the 400/409; rethrow anything else. The DB unique index is the single source of truth, so racing requests get 201 + the endpoint's own 400/409 and message. (Without the catch, `errorHandler` would still map the `P2002` to a generic `409 Resource already exists`, i.e. the wrong status/message for register and createCollection.) This `try/catch` counts as "real work" under the rule above.
- **Deletes** put the ownership condition into the `where` (`deleteMany({ where: { ..., collection: { userId } } })`) so the success path is one query; only when `count === 0` does `removeImageFromCollection` run `findOwnedCollection` to choose between `Collection not found` and `Image not found in this collection`.
- **Status codes in use:**
  - duplicate collection name → 400
  - duplicate image in collection → 409
  - any login failure (bad body, unknown email, wrong password) → 401 `Invalid credentials`
  - duplicate email on register → 400
- **Request/response shapes:**
  - The image routes key off the **Unsplash photo id**. `DELETE /api/collections/:id/images/:imageId` uses `imageId` = the Unsplash id (`collection_images.image_id`), not the row's UUID.
  - Collection responses are mapped to snake_case by the functions in `src/mappers/collectionMappers.ts` (`toCollectionDto`, `toImageDto`, …); add or rename response fields there, not in handlers. The Unsplash proxy routes pass the **raw Unsplash JSON** through unchanged, so the frontend types mirror Unsplash's schema.

## Unsplash proxy

- Every Unsplash API call goes through `unsplashFetch(path, params?)` in `src/lib/unsplash.ts`, which adds the base URL, `Authorization: Client-ID …` / `Accept-Version: v1` headers and the 8 s timeout. Only the original-image fetch in `downloadPhoto` calls `fetch` directly (it hits Unsplash's CDN, not the API). Search defaults to `per_page=10`.
- Inputs are validated by `schemas/unsplashSchemas.ts` before reaching the upstream URL: `:id` must match `[A-Za-z0-9_-]{1,64}`, `page` ≥ 1, `per_page` 1–30; otherwise 400. Keep `encodeURIComponent` on any param placed in an upstream path.
- Every upstream `fetch` carries `signal: AbortSignal.timeout(...)`: 8 s for API calls (below the frontend axios 10 s timeout), 30 s for the original-image fetch (the frontend download has no timeout). A `TimeoutError` → `504 { error }` via `handleFetchError`; other errors go to `next(err)`. The timeout also covers reading the body, so the download sets its headers only after `arrayBuffer()` resolves.
- Successful `search` and `photos/:id` responses set `Cache-Control: public, s-maxage=300, stale-while-revalidate=600` for Vercel's edge cache (they don't depend on the user). Set it only on success, never on errors, and never on the download route (Unsplash requires the tracking call on every download).
- The download route first calls Unsplash's `/photos/:id/download`, which Unsplash's API guidelines require for download tracking. It then fetches the returned URL and sends the bytes back as an attachment, always named `<id>.jpg`.

## Rate limiting & security headers

- `helmet()` is applied globally in `app.ts`. Its default `Cross-Origin-Resource-Policy: same-origin` is fine because the frontend only calls the API via axios (CORS mode). If something ever loads a backend URL directly (e.g. `<img src>`), loosen it.
- Limiters live in `middlewares/rateLimit.ts` (in-memory, per IP, `429 { error }`): `loginLimiter` (10 failed / 15 min), `registerLimiter` (5 / hour), `unsplashLimiter` (100 / 15 min, mounted on the whole `/api/unsplash` router). On Vercel each instance keeps its own counter, so these only stop crude abuse. All three are skipped when `NODE_ENV=test`.
- `trust proxy` is set to `1` only in production (Vercel's proxy). Without it every request shares the proxy's IP and one counter.

## Environment variables

- `src/lib/env.ts` loads `dotenv` and parses `process.env` with Zod once, at import time; a missing or malformed variable throws on startup (the error lists names and reasons, never values). Read config as `env.X` — don't touch `process.env` elsewhere in `src/`. Add any new variable to the schema.
- Rules worth knowing: `JWT_SECRET` ≥ 32 chars; `JWT_EXPIRES_IN` must carry a unit (`7d`, `12h`), because jsonwebtoken reads a bare numeric string as milliseconds; `FRONTEND_URL` must be a bare origin (no path or trailing slash) or CORS won't match; `DATABASE_URL` must be a `postgres://`/`postgresql://` URL.
- `prisma.config.ts` (used by the Prisma CLI) still reads `process.env` directly, so `prisma generate` keeps working at build time without the runtime variables.

## Auth details

- **Bearer only, no cookies.** Don't reintroduce cookie auth: in production it would need `SameSite=None` (cross-site Vercel domains), which reopens CSRF. The frontend axios client has no `withCredentials`. CORS still sets `credentials: true` only so the previous frontend build (which sent `withCredentials`) keeps working during the simultaneous Vercel deploy — remove it in a follow-up (TODO in `app.ts`).
- Token handling lives in `lib/auth.ts`: `signToken` / `verifyToken` both pin `HS256`; `verifyToken` validates the payload with Zod and returns `userId` or `null`. Token lifetime comes only from `JWT_EXPIRES_IN`.
- `AuthSchema` (in `authController.ts`) trims + lowercases `email` before validating, and limits `password` to 8 chars – 72 **bytes** (bcrypt ignores anything past 72 bytes). Emails in the DB are therefore always lowercase (migration `20261129000000_normalize_user_emails` converted existing rows).
- `login` always runs `bcrypt.compare`, against `DUMMY_PASSWORD_HASH` when the email doesn't exist, so response time doesn't reveal whether an account exists. If you change `BCRYPT_ROUNDS`, regenerate the dummy hash with the same cost. `register` still answers `Email already in use`, which does reveal existence; accepted for this project.

## Tests

- `tests/*.test.ts` drive the real `app` through supertest (no server/port) against the `unsplash_collection_test` DB from `.env.test` (committed; no real secrets). `vitest.config.ts` injects `.env.test` into the workers; `dotenv` in `env.ts` never overrides it, so `.env` can't leak in.
- `tests/globalSetup.ts` runs `prisma migrate deploy` once (it also creates the DB). `tests/setup.ts` refuses to run unless `NODE_ENV=test` and the URL contains `_test`, then `TRUNCATE`s all tables before **every** test — so each test builds its own users/collections via `tests/helpers.ts` (`registerUser`, `createCollection`, `imagePayload`). Files run sequentially (`fileParallelism: false`) because they share the DB.
- Unsplash tests stub global `fetch` with `vi.stubGlobal`; supertest uses `node:http`, so only the controller's upstream calls are intercepted. Never hit the real Unsplash API from tests.
- Lint covers `tests/` too, with `no-unsafe-assignment` off there (`expect.any()` is typed `any`).

## Database / migrations

- Cascade is only partial: `User → Collection` uses `onDelete: Cascade`, but `CollectionImage → Collection` doesn't. Deleting a collection (no endpoint exists yet) needs a schema change or must delete its images first.
- `20260521000000_add_users_auth` is a hand-edited migration with a data step: it assigns legacy collections to a placeholder `default@example.com` user whose `password_hash` is empty. Write any future migration that touches existing rows the same way: edit the SQL produced by `prisma migrate dev --create-only` before applying it.
- `server.ts` only logs DB connection failures and doesn't exit. `unhandledRejection` and `uncaughtException` are also logged without exiting. Because the process stays up, a `DATABASE_URL` that is well-formed but unreachable (wrong host or password) shows up as 500s on requests rather than as a crash. A missing or malformed one is caught at startup by `env.ts`.

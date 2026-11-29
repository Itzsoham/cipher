# Cipher

A personal, zero-knowledge encrypted vault for passwords, secure notes and files. Web only. See [docs/PLAN.md](docs/PLAN.md) for the full plan and [SECURITY.md](SECURITY.md) for the security model and its limits.

**Status:** v1 feature-complete (Phases 1–6: account auth, vault crypto, vault flows, entries, file attachments, encrypted backup/restore). Not yet deployed. Operational procedures live in [docs/RUNBOOK.md](docs/RUNBOOK.md).

## Layout

| Path | What it is |
|---|---|
| `apps/web` | Next.js 16 app (App Router). Better Auth, pages, `src/proxy.ts` (CSP and auth redirect). |
| `packages/ui` | shadcn/ui components and the Tailwind v4 stylesheet, shared as `@cipher/ui`. |
| `packages/db` | Prisma 7 schema, migrations and the `prisma` client (`@cipher/db`). |
| `packages/crypto` | Vault crypto: Argon2id KDF, AES-GCM, AAD binding, padding, recovery keys, export crypto. |
| `packages/eslint-config`, `packages/typescript-config` | Shared config. |

## Setup

Requires Node 22.

```sh
corepack enable            # or: corepack enable --install-directory <dir on PATH> pnpm
pnpm install
cp .env.example .env       # then fill it in (see below)
pnpm --filter @cipher/db db:migrate
pnpm dev                   # http://localhost:3000
```

There is one `.env`, at the repo root. `apps/web/scripts/next.mjs`, `prisma.config.ts` and `playwright.config.ts` read it when present. Variables already set in the environment always win, so CI and Vercel need no file.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon **pooled** connection, used at runtime. |
| `DIRECT_URL` | Neon **direct** connection, used by Prisma migrations. |
| `BETTER_AUTH_SECRET` | At least 32 random bytes (`openssl rand -base64 32`). |
| `BETTER_AUTH_URL` | Public origin of the app. |
| `SIGNUP_ALLOWLIST` | Comma-separated emails allowed to sign up. Empty refuses everyone. |
| `MAIL_TRANSPORT` | `file` (writes to `apps/web/.mail/*.json`) for dev, test and CI; `resend` in production. |
| `MAIL_FROM` | Sender shown on messages. |
| `RESEND_API_KEY` | Required when `MAIL_TRANSPORT=resend`. |
| `STORAGE_DRIVER` | `local` in dev/test/CI, `r2` in production. Production refuses to start on `local`. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT` | Cloudflare R2 credentials for encrypted file blobs. |
| `LOCAL_STORAGE_SECRET` | ≥32 random bytes; HMAC key for the local presigned-URL driver. |
| `CRON_SECRET` | Bearer token for `/api/cron/cleanup-orphaned-files`. Vercel Cron sends it automatically. |
| `E2E` | `1` only in Playwright. Raises the auth rate-limit ceilings so the suite is not throttled as one IP. |

Until Resend is wired up in production, verification and reset links are in `apps/web/.mail/`. Open the newest JSON file and follow its `url`.

## Commands

```sh
pnpm turbo typecheck lint test build   # what CI runs first
pnpm turbo test:e2e                    # Playwright (builds, then runs on port 3100)
pnpm --filter @cipher/db db:migrate    # create/apply a migration (dev)
pnpm --filter @cipher/db db:deploy     # apply migrations (CI/prod)
pnpm --filter @cipher/db db:studio     # Prisma Studio
```

The e2e suite uses accounts at `@e2e.test` and deletes them (and clears rate-limit rows) before each run. Locally it runs against `DATABASE_URL`. In CI it runs against a throwaway `postgres:17` container.

**Do not trust "tests pass" without a run.** A full local run on 2026-10-14 found a real failure that CI had been hiding with its retry (auth sign-in tests tripped the per-IP rate limiter). Run the whole suite, not a subset, before trusting a green board.

## Notes

- **pnpm 10, not 12.** The corepack bundled with Node 22.15 cannot run pnpm 11+, so `packageManager` pins `pnpm@10.34.5`. For the same reason CI uses `pnpm/action-setup@v4`.
- **Schema.** The Better Auth models were generated once with `auth generate`. `schema.prisma` is maintained by hand from now on.
- **Allowlist responses.** A refused sign-up gets the same response as an accepted one (Better Auth does this when email verification is required), so the API does not reveal which emails are allowlisted. No account is created and no mail is sent.

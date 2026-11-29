# Cipher Runbook

Operational procedures. The feature work for v1 is done; what matters now is deploying it correctly, proving it works against the real storage backend, and being able to recover when something is lost.

Design docs: [PLAN.md](PLAN.md), [CRYPTO.md](CRYPTO.md), [PHASE-6.md](PHASE-6.md). Security model and its limits: [../SECURITY.md](../SECURITY.md).

---

## 1. Deploy to Vercel

1. Push to `main`. CI (`.github/workflows/ci.yml`) runs typecheck, lint, unit tests, build, and the full Playwright suite against a throwaway `postgres:17`.
2. In Vercel: **Add New Project → Import** `https://github.com/Itzsoham/cipher.git`.
3. Set **Root Directory** to `apps/web`. The install command must build the whole workspace:
   - Install Command: `cd ../.. && pnpm install --frozen-lockfile && pnpm db:generate && cd apps/web`
   - Build Command: `cd ../.. && pnpm turbo build --filter @cipher/web... && cd apps/web`
   - Output Directory: leave at the default that Vercel detects (`.next`)
4. Apply the database migrations once from your machine against the **direct** Neon URL:
   ```sh
   DIRECT_URL="postgresql://…direct…" pnpm --filter @cipher/db db:deploy
   ```
   Migrations are not run by the Vercel build.
5. Add the environment variables (below) to **Production** *and* **Preview**. Do not skip Preview; the cron and R2 checks behave differently there.

### Required environment variables

| Variable | Value | Notes |
|---|---|---|
| `DATABASE_URL` | Neon **pooled** URL | Runtime queries. |
| `DIRECT_URL` | Neon **direct** URL | Migrations only. |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` | Never rotate casually: rotating it invalidates every session. |
| `BETTER_AUTH_URL` | `https://<your-domain>` | Must match the deployed origin exactly. |
| `SIGNUP_ALLOWLIST` | Your email | Empty refuses every sign-up. |
| `MAIL_TRANSPORT` | `resend` | `file` in dev/CI. |
| `MAIL_FROM` | `Cipher <onboarding@resend.dev>` | Only delivers to the Resend account owner until a domain is verified. |
| `RESEND_API_KEY` | from Resend | Required when `MAIL_TRANSPORT=resend`. |
| `STORAGE_DRIVER` | `r2` | Production refuses to start on `local`. |
| `R2_ACCOUNT_ID` | Cloudflare dashboard | |
| `R2_ACCESS_KEY_ID` | bucket-scoped token id | See §3. |
| `R2_SECRET_ACCESS_KEY` | bucket-scoped token secret | |
| `R2_BUCKET_NAME` | bucket name | |
| `R2_ENDPOINT` | `https://<account_id>.r2.cloudflarestorage.com` | |
| `CRON_SECRET` | `openssl rand -base64 32` | Required. Without it the cleanup route returns 500 and orphaned blobs accumulate forever. |
| `LOCAL_STORAGE_SECRET` | not needed in production | Local presigned-URL HMAC key, dev/CI only. |
| `E2E` | **unset** in production | `1` only raises the auth rate-limit ceilings for Playwright. |

### Cron

`apps/web/vercel.json` schedules `/api/cron/cleanup-orphaned-files` daily at 03:17 UTC. It deletes R2 objects with no matching `VaultEntry` row that are older than 24 hours. Vercel sends `Authorization: Bearer $CRON_SECRET` automatically, so `CRON_SECRET` must exist in the environment for the schedule to do anything.

Verify by hand after the first deploy:

```sh
# 401 (or 403 with a wrong token)
curl -i https://<your-domain>/api/cron/cleanup-orphaned-files
curl -i -H "Authorization: Bearer wrong" https://<your-domain>/api/cron/cleanup-orphaned-files
# 200 with {"cleaned":N,"foundOrphans":N}
curl -i -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/cron/cleanup-orphaned-files
```

Status codes are `401` (no header), `403` (wrong token, timing-safe compare), `200` (ran).

---

## 2. Before real data goes in

Do these in order. Do not skip to step 4.

1. **R2 smoke test on the real bucket.** With `STORAGE_DRIVER=r2` deployed: attach a file, download it back, confirm byte-identity, then try a >25 MB upload and confirm it is refused by the presign route. Check the bucket directly and confirm the object key is `u/<userId>/<uuid>` with no filename in it.
2. **Full restore drill.** Export a `.cipher` archive → wipe the database → sign up a fresh account → restore from the archive → open one password entry and one file. If this does not work end to end, nothing real goes in.
3. **Two weeks on dummy data.** Live with it daily and notice whether you actually open it.
4. **Migrate real data gradually,** least critical first. Keep your Cryptomator copy of PAN details and customer IDs until you trust it.
5. **Store the recovery key and the export passphrase in two separate places,** outside the vault. Losing both with no `.cipher` archive is unrecoverable by design.

---

## 3. Rotating the R2 token

1. Cloudflare dashboard → **R2 → Manage R2 API Tokens → Create API Token**.
2. Scope it to **Object Read & Write on the one bucket only**, with the **Admin** read scope the SDK needs for `listAllObjects` (the orphan cleanup lists the `u/` prefix). Do not use an account-wide token.
3. Add the new key to Vercel as `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` (Production and Preview).
4. Redeploy, then confirm: upload a file, download it, and hit the cron endpoint by hand for a `200`.
5. Only then delete the old token in Cloudflare.

Keep the old token valid until step 4 passes. Rotating does not affect existing objects — only the ability to reach them.

---

## 4. Total-loss restore

Total loss means: the Neon database is gone or the R2 bucket is gone, but you have a `.cipher` export archive and the export passphrase.

A raw database snapshot **cannot** be restored on its own. Entry ciphertexts are bound to `entryId`, `userId` and `r2Key` through the GCM AAD, so re-assigning rows into a new account makes them permanently unreadable. The `.cipher` archive is the only supported restore path.

1. Stand the app back up: new Neon database, `pnpm --filter @cipher/db db:deploy`, same R2 bucket if it survived, new deploy.
2. Sign up with the allowlisted email and complete vault setup. This creates a **new** vault key and a **new** user id.
3. Unlock the vault, then go to **Settings → Restore from backup**.
4. Choose the `.cipher` file, enter the **export passphrase** (not the master password), and press **Verify Backup Only**. This pass writes nothing. It checks the manifest schema, KDF bounds, URL schemes, file sizes, ZIP integrity, and every blob MAC tag.
5. Read the audit summary, then press **Confirm & Restore Vault**. Entries and blobs are re-encrypted in the browser under the new vault key and committed in batches.
6. Open one password entry and one file to confirm.

Two secrets are involved in a restore and they are not interchangeable: the **master password** unlocks the vault, the **export passphrase** decrypts the archive. If the export passphrase is lost, the archive is unreadable — there is no reset.

If you have lost the **master password** but still have the **recovery key**, use the recovery wizard on the existing deployment instead. That re-wraps the vault key and issues a new recovery key. Do not restore from an archive in that case; the existing data is intact.

---

## 5. Deleting your own account (by hand)

There is no self-service account deletion, by design: sign-up is allowlist-only and this is a single-user vault. To retire an account:

1. Make a `.cipher` export first and verify it opens. There is no undo.
2. Delete the user row. `User` cascades to `VaultConfig`, `VaultEntry`, `Session`, `Account` and `Verification` (Prisma `onDelete: Cascade`), so one delete covers the database:
   ```sh
   pnpm --filter @cipher/db db:studio   # User → delete the row
   ```
   or in SQL: `DELETE FROM "User" WHERE email = 'you@example.com';`
3. Delete the encrypted blobs. The cron will do this within 24 hours, but do it explicitly so nothing is left behind:
   ```sh
   # Cloudflare dashboard → R2 bucket → delete everything under u/<userId>/
   ```
4. Remove the email from `SIGNUP_ALLOWLIST` in Vercel if you do not want it re-usable.

---

## 6. When something breaks

| Symptom | First thing to check |
|---|---|
| App 500s on boot in production | `STORAGE_DRIVER` is not `r2`, or an R2 variable is missing. The app refuses to start on the local driver. |
| Uploads fail, entries work | R2 credentials, bucket CORS (PUT/GET from the app origin), or the presign rate limit (60 req/min shared across entry mutations). |
| Cleanup never runs | `CRON_SECRET` unset (500), wrong schedule in `apps/web/vercel.json`, or the project root directory is not `apps/web`. |
| Sign-in fails with 429 in E2E only | `E2E=1` missing from the Playwright web server env; the suite shares one IP and trips the real 5/60 s limit. |
| Verification/reset mail never arrives | `MAIL_TRANSPORT=resend`, `RESEND_API_KEY`, and `MAIL_FROM`; with `onboarding@resend.dev` only the Resend account owner receives mail. |
| Vault will not unlock | Wrong master password, or the recovery key. Both keys are gone and no `.cipher` archive exists: unrecoverable, by design. Do not start rebuilding; check §4 first. |
| Someone wants "one more feature" | The deferred list in [PLAN.md](PLAN.md) is deliberate. Adding features is not the risk; skipping the smoke test, the restore drill and the backups is. |
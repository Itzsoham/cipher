import { users } from "./constants"
import { clearRateLimits, deleteE2eUsers } from "./db"
import { createVerifiedUser, expect, setupVault, signIn, test } from "./helpers"

test.describe("Security Invariants & Mutation Backfill (Phases 4 & 5 Gaps)", () => {
  test.beforeEach(async () => {
    test.setTimeout(90_000)
    await deleteE2eUsers()
    await clearRateLimits()
  })

  test.afterAll(async () => {
    await deleteE2eUsers()
    await clearRateLimits()
  })

  test("cron cleanup authentication: rejects missing or invalid secrets and accepts timing-safe valid secret", async ({
    request,
  }) => {
    // 1. Missing header -> 401
    const noHeaderRes = await request.get("/api/cron/cleanup-orphaned-files")
    expect(noHeaderRes.status()).toBe(401)

    // 2. Invalid secret -> 403
    const badSecretRes = await request.get("/api/cron/cleanup-orphaned-files", {
      headers: { Authorization: "Bearer totally-invalid-secret-key-123" },
    })
    expect(badSecretRes.status()).toBe(403)

    // 3. Valid secret (from env) -> 200
    const cronSecret =
      process.env.CRON_SECRET || "dev-cron-secret-for-testing-only"
    const validSecretRes = await request.get(
      "/api/cron/cleanup-orphaned-files",
      {
        headers: { Authorization: `Bearer ${cronSecret}` },
      }
    )
    expect(validSecretRes.status()).toBe(200)
    const json = await validSecretRes.json()
    expect(json).toHaveProperty("cleaned")
  })

  test("isolated stale CAS write: server returns 409 Conflict when entryVersion is stale", async ({
    page,
  }) => {
    await createVerifiedUser(page, users.vaultEntries)
    await signIn(page, users.vaultEntries)
    await expect(page).toHaveURL(/\/vault$/, { timeout: 15_000 })
    await setupVault(page)

    // Create entry
    await page.getByRole("button", { name: "New Entry" }).click()
    await page.locator("#entry-title").fill("CAS Test Entry")
    await page.locator("#entry-username").fill("cas-user")
    await page.locator("#entry-password").fill("cas-secret-password-123")
    await page.getByRole("button", { name: "Create Entry" }).click()
    await expect(page.getByRole("heading", { name: "CAS Test Entry" })).toBeVisible({
      timeout: 15_000,
    })

    // Edit entry once in UI to bump version to 2
    await page.getByRole("button", { name: /CAS Test Entry/ }).click()
    await page.getByRole("button", { name: "Edit" }).first().click()
    await page.locator("#entry-title").fill("CAS Test Entry (Bumped)")
    await page.getByRole("button", { name: "Save Changes" }).click()
    await expect(page.getByText("Entry updated successfully")).toBeVisible({
      timeout: 15_000,
    })

    // Fetch the entry list to get its ID and confirmed version
    const listRes = await page.request.get("/api/vault/entries")
    expect(listRes.status()).toBe(200)
    const entries = await listRes.json()
    const target = entries.find((e: { encryptedData: string }) => !!e)
    expect(target).toBeDefined()
    expect(target.entryVersion).toBe(2)

    // Now deliberately submit an update with stale version 1
    const stalePutRes = await page.request.put(
      `/api/vault/entries/${target.id}`,
      {
        data: {
          id: target.id,
          type: target.type,
          encryptedData: target.encryptedData,
          iv: target.iv,
          entryVersion: 1, // STALE! Expected 2
        },
      }
    )

    // Server must reject with 409 Conflict
    expect(stalePutRes.status()).toBe(409)
    const errorJson = await stalePutRes.json()
    expect(errorJson.error).toMatch(/stale version/i)
  })

  test("foreign r2Key rejection: server returns 403 Forbidden when r2Key belongs to different user", async ({
    page,
  }) => {
    await createVerifiedUser(page, users.vaultFiles)
    await signIn(page, users.vaultFiles)
    await expect(page).toHaveURL(/\/vault$/, { timeout: 15_000 })
    await setupVault(page)

    // Attempt to commit a file entry pointing to foreign r2Key prefix
    const foreignRes = await page.request.post("/api/vault/entries", {
      data: {
        id: crypto.randomUUID(),
        type: "file",
        encryptedData: Buffer.from("dummy-encrypted-metadata").toString(
          "base64"
        ),
        iv: "00112233445566778899aabb",
        r2Key:
          "u/some-other-hostile-user-id/11111111-2222-3333-4444-555555555555",
        blobIv: "00112233445566778899aabb",
        blobSize: 100,
      },
    })

    expect(foreignRes.status()).toBe(403)
    const errorJson = await foreignRes.json()
    expect(errorJson.error).toMatch(/Forbidden.*r2Key does not belong/i)
  })

  test("presign rate limit: 11 rapid requests trigger 429 Too Many Requests", async ({
    page,
  }) => {
    await createVerifiedUser(page, users.vaultRecover)
    await signIn(page, users.vaultRecover)
    await expect(page).toHaveURL(/\/vault$/, { timeout: 15_000 })
    await setupVault(page)

    // Fire 11 rapid presign requests
    const results = []
    for (let i = 0; i < 11; i++) {
      const res = await page.request.post("/api/vault/files/presign-upload", {
        data: {
          entryId: crypto.randomUUID(),
          blobSize: 1024,
        },
      })
      results.push(res.status())
    }

    // The 11th request MUST be 429
    expect(results[10]).toBe(429)
  })

  test("zero storage leakage: locked vault purges decrypted plaintext from localStorage and sessionStorage", async ({
    page,
  }) => {
    await createVerifiedUser(page, users.vault)
    await signIn(page, users.vault)
    await expect(page).toHaveURL(/\/vault$/, { timeout: 15_000 })
    await setupVault(page)

    // Create entry with high-entropy secret string
    const secretPassword = "ExtremelyUniquePlaintextSecret98765$"
    await page.getByRole("button", { name: "New Entry" }).click()
    await page.locator("#entry-title").fill("Leak Audit Test")
    await page.locator("#entry-username").fill("audit-user")
    await page.locator("#entry-password").fill(secretPassword)
    await page.getByRole("button", { name: "Create Entry" }).click()
    await expect(page.getByRole("heading", { name: "Leak Audit Test" })).toBeVisible({
      timeout: 15_000,
    })

    // Lock vault
    await page.getByRole("button", { name: "Lock vault" }).click()
    await expect(page.getByText("Unlock Your Vault")).toBeVisible({
      timeout: 15_000,
    })

    // Inspect localStorage and sessionStorage
    const storageAudit = await page.evaluate((secret) => {
      const localStr = JSON.stringify(window.localStorage)
      const sessionStr = JSON.stringify(window.sessionStorage)
      return {
        leakedInLocal: localStr.includes(secret),
        leakedInSession: sessionStr.includes(secret),
        localRaw: localStr,
      }
    }, secretPassword)

    expect(storageAudit.leakedInLocal).toBe(false)
    expect(storageAudit.leakedInSession).toBe(false)
  })
})

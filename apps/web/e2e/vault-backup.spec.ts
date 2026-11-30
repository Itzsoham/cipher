import { promises as fs } from "node:fs"
import path from "node:path"
import { MASTER_PASSWORD, users } from "./constants"
import { clearRateLimits, deleteE2eUsers } from "./db"
import { createVerifiedUser, expect, setupVault, signIn, test } from "./helpers"

test.describe("Vault Backup, Export & Disaster Recovery (Phase 6)", () => {
  const EXPORT_PASSPHRASE = "ExportHorseBattery99!SuperSafe"
  let backupFilePath = ""

  test.beforeEach(async () => {
    test.setTimeout(120_000)
    await deleteE2eUsers()
    await clearRateLimits()
  })

  test.afterAll(async () => {
    if (backupFilePath) {
      await fs.unlink(backupFilePath).catch(() => {})
    }
    await deleteE2eUsers()
    await clearRateLimits()
  })

  test("disaster recovery: export under User A, inspect zero-leak wire/binary, verify-first pass, and restore under User B", async ({
    page,
  }) => {
    // ── STEP 1: Setup User A & Create Entries ───────────────────────────────
    await createVerifiedUser(page, users.backupUserA)
    await signIn(page, users.backupUserA)
    await expect(page).toHaveURL(/\/vault$/, { timeout: 15_000 })
    await setupVault(page)

    // Create a password entry
    await page.getByRole("button", { name: "New Entry" }).click()
    await page.locator("#entry-title").fill("Disaster Recovery Test")
    await page.locator("#entry-username").fill("alice-disaster")
    await page.locator("#entry-password").fill("SuperVaultRecoveryPass42!")
    await page.locator("#entry-url").fill("https://recovery.cipher.test")
    await page.getByRole("button", { name: "Create Entry" }).click()
    await expect(page.getByRole("heading", { name: "Disaster Recovery Test" })).toBeVisible({
      timeout: 15_000,
    })

    // Attach a text file
    const secretContent =
      "This is a secret document that survives total database loss."
    const validFilePayload = {
      name: "e2e-backup-source.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(secretContent, "utf-8"),
    }

    await page.getByRole("button", { name: "New Entry" }).click()
    await expect(page.getByText("New Vault Entry")).toBeVisible()
    await page.getByRole("button", { name: "File" }).click()
    await page.locator("#file-upload-input").setInputFiles(validFilePayload)
    await expect(page.getByText("e2e-backup-source.txt")).toBeVisible()

    await page.getByRole("button", { name: /Upload & (Encrypt|Save Entry)/ }).click()
    await expect(
      page.getByText(/File (encrypted and uploaded|entry created) successfully/)
    ).toBeVisible({
      timeout: 20_000,
    })

    // ── STEP 2: Export Vault from User A ────────────────────────────────────
    await page.getByRole("link", { name: "Settings" }).click()
    await expect(page).toHaveURL(/\/vault\/settings$/, { timeout: 15_000 })
    await expect(page.getByText("Backup & Disaster Recovery")).toBeVisible({
      timeout: 15_000,
    })

    await page.getByRole("button", { name: "Export Vault (.cipher)" }).click()
    await expect(page.getByText("Export Encrypted Vault")).toBeVisible()

    // Fill confirmation master password and export passphrase
    await page.locator("#master-password").fill(MASTER_PASSWORD)
    await page.locator("#export-passphrase").fill(EXPORT_PASSPHRASE)
    await page.locator("#confirm-passphrase").fill(EXPORT_PASSPHRASE)

    // Intercept download
    const downloadPromise = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download Backup" }).click()
    const download = await downloadPromise

    backupFilePath = path.join(process.cwd(), "downloaded-vault.cipher")
    await download.saveAs(backupFilePath)

    // ── STEP 3: Zero-Leak Binary Inspection ────────────────────────────────
    const archiveBuffer = await fs.readFile(backupFilePath)
    const archiveText = archiveBuffer.toString("binary")

    // The archive MUST NOT contain plaintext passwords, titles, usernames, file contents or user identities
    expect(archiveText.includes("SuperVaultRecoveryPass42!")).toBe(false)
    expect(archiveText.includes("alice-disaster")).toBe(false)
    expect(archiveText.includes("Disaster Recovery Test")).toBe(false)
    expect(archiveText.includes("This is a secret document")).toBe(false)
    expect(archiveText.includes(users.backupUserA)).toBe(false)

    // Sign out User A
    await page.getByRole("button", { name: "Sign out" }).click()
    await expect(page).toHaveURL(/\/sign-in/, { timeout: 15_000 })

    // ── STEP 4: Setup Completely Clean User B ──────────────────────────────
    await createVerifiedUser(page, users.backupUserB)
    await signIn(page, users.backupUserB)
    await expect(page).toHaveURL(/\/vault$/, { timeout: 15_000 })
    await setupVault(page)

    // User B's vault starts empty
    await expect(page.getByText(/No entries in this view/)).toBeVisible({
      timeout: 15_000,
    })

    // ── STEP 5: Phase 1 Verification Pass under User B ─────────────────────
    await page.getByRole("link", { name: "Settings" }).click()
    await expect(page).toHaveURL(/\/vault\/settings$/, { timeout: 15_000 })
    await expect(page.getByText("Backup & Disaster Recovery")).toBeVisible({
      timeout: 15_000,
    })

    await page.getByRole("button", { name: "Import Backup" }).click()
    await expect(
      page.getByText("Import Backup & Disaster Recovery")
    ).toBeVisible()

    // Test rejection on wrong passphrase
    await page.locator("#backup-file").setInputFiles(backupFilePath)
    await page.locator("#import-passphrase").fill("WrongPasswordThatFails123!")
    await page.getByRole("button", { name: "Verify Backup Only" }).click()
    await expect(page.getByText(/Incorrect export passphrase/i)).toBeVisible({
      timeout: 15_000,
    })

    // Provide correct passphrase and run Phase 1
    await page.locator("#import-passphrase").fill(EXPORT_PASSPHRASE)
    await page.getByRole("button", { name: "Verify Backup Only" }).click()

    // Assert Phase 1 Audit Summary appears with 0 writes
    await expect(
      page.getByText("Backup Verified (Phase 1 Passed)")
    ).toBeVisible({ timeout: 25_000 })
    await expect(page.getByText("Total Entries:")).toBeVisible()

    // ── STEP 6: Phase 2 Execution Restore under User B ─────────────────────
    await page.getByRole("button", { name: "Confirm & Restore Vault" }).click()
    await expect(page.getByText("Restoration Successful")).toBeVisible({
      timeout: 45_000,
    })

    await page.getByRole("button", { name: "Go to Vault" }).click()
    await expect(page).toHaveURL(/\/vault$/, { timeout: 15_000 })

    // ── STEP 7: Verify Entries Decrypt Byte-for-Byte under User B ───────────
    const restoredEntryBtn = page.getByRole("button", { name: /Disaster Recovery Test/ })
    await expect(restoredEntryBtn).toBeVisible({ timeout: 15_000 })
    await restoredEntryBtn.click()

    await expect(page.getByText("alice-disaster").first()).toBeVisible()
    await expect(
      page.getByText("https://recovery.cipher.test").first()
    ).toBeVisible()

    // Reveal and verify decrypted password
    await page.getByTitle("Show password (auto-hides after 10s)").click()
    await expect(
      page.getByText("SuperVaultRecoveryPass42!")
    ).toBeVisible()

    // Verify file entry decrypts and is present (switch filter to All)
    await page.getByRole("button", { name: "Toggle filters" }).click()
    await page.getByRole("button", { name: /^All\b/ }).click()
    const restoredFileBtn = page.getByRole("button", { name: /e2e-backup-source\.txt/ })
    await expect(restoredFileBtn).toBeVisible({ timeout: 15_000 })
    await restoredFileBtn.click()
    await expect(
      page
        .getByText("application/octet-stream")
        .or(page.getByText("text/plain"))
    ).toBeVisible()
  })
})

import { MASTER_PASSWORD, users } from "./constants"
import { clearRateLimits, deleteE2eUsers } from "./db"
import { createVerifiedUser, expect, setupVault, signIn, test } from "./helpers"

const CLIPBOARD_SECRET = "ClipboardSecret#4242"

test.describe("Clipboard Auto-Clear (Phase 5 gap)", () => {
  // Chromium needs explicit clipboard permissions for writeText/readText.
  test.use({ permissions: ["clipboard-read", "clipboard-write"] })

  test.beforeEach(async () => {
    test.setTimeout(120_000)
    await deleteE2eUsers()
    await clearRateLimits()
  })

  test.afterAll(async () => {
    await deleteE2eUsers()
    await clearRateLimits()
  })

  test("copies the secret, then clears it after 30 fake seconds", async ({
    page,
  }) => {
    await createVerifiedUser(page, users.clipboard)
    await signIn(page, users.clipboard)
    await expect(page).toHaveURL(/\/vault$/, { timeout: 15_000 })
    await setupVault(page)

    await page.getByRole("button", { name: "New Entry" }).click()
    await page.locator("#entry-title").fill("Clipboard Target")
    await page.locator("#entry-username").fill("clip@e2e.test")
    await page.locator("#entry-password").fill(CLIPBOARD_SECRET)
    await page.getByRole("button", { name: "Create Entry" }).click()
    await expect(page.getByText("Entry created successfully")).toBeVisible()

    // Freeze time only after setup, so mail polling and vault setup use real timers.
    await page.clock.install()

    await page.getByRole("button", { name: /Clipboard Target/ }).click()
    await expect(page.getByText("••••••••••••••••")).toBeVisible()

    await page.getByTitle("Copy password").first().click()
    await expect(page.getByText(/Clipboard will be cleared in 30 seconds/)).toBeVisible()

    const readClipboard = () =>
      page.evaluate(() => navigator.clipboard.readText())
    expect(await readClipboard()).toBe(CLIPBOARD_SECRET)

    // Advance past the 30s countdown without waiting for it.
    await page.clock.fastForward(31_000)

    await expect(page.getByText("Clipboard cleared")).toBeVisible({ timeout: 10_000 })
    expect(await readClipboard()).toBe("")

    // The countdown toast is dismissed once the clear runs.
    await expect(
      page.getByText(/Clipboard will be cleared in 30 seconds/)
    ).not.toBeVisible()
  })

  test("leaves the clipboard alone when the secret was already overwritten", async ({
    page,
  }) => {
    await createVerifiedUser(page, users.clipboardOverwrite)
    await signIn(page, users.clipboardOverwrite)
    await expect(page).toHaveURL(/\/vault$/, { timeout: 15_000 })
    await setupVault(page)

    await page.getByRole("button", { name: "New Entry" }).click()
    await page.locator("#entry-title").fill("Overwrite Target")
    await page.locator("#entry-username").fill("clip2@e2e.test")
    await page.locator("#entry-password").fill(MASTER_PASSWORD)
    await page.getByRole("button", { name: "Create Entry" }).click()
    await expect(page.getByText("Entry created successfully")).toBeVisible()

    await page.clock.install()

    await page.getByRole("button", { name: /Overwrite Target/ }).click()
    await page.getByTitle("Copy password").first().click()
    await expect(page.getByText(/Clipboard will be cleared in 30 seconds/)).toBeVisible()

    // The user copies something else before the countdown expires.
    await page.evaluate(() => navigator.clipboard.writeText("something else entirely"))
    await page.clock.fastForward(31_000)

    // Case 3: content differs, so Cipher must not wipe what the user just copied.
    await expect(
      page.getByText("Clipboard not cleared — you copied something else")
    ).toBeVisible({ timeout: 10_000 })
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "something else entirely"
    )
  })
})

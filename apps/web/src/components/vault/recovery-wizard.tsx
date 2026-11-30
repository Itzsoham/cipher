"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import {
  deriveRecoveryKek,
  importKek,
  unwrapVaultKey,
  wrapVaultKey,
} from "@cipher/crypto"
import { useVault } from "@/hooks/use-vault"
import {
  parseRecoveryKey,
  generateRecoveryKey,
  extractLastGroup,
} from "@/lib/vault/recovery-key"
import {
  evaluatePasswordStrength,
  type PasswordStrengthResult,
} from "@/lib/vault/password-strength"
import { deriveKeyWithWorker } from "@/lib/vault/worker-client"
import { hexToBytes, bytesToHex } from "@/lib/vault/hex"

interface RecoveryWizardProps {
  user: {
    id: string
    email: string
    name?: string | null
  }
  onCancel?: () => void
  onComplete?: () => void
}

interface StagedRecoveryData {
  vk: CryptoKey // extractable VK in single-session recovery flow
  oldConfigUpdatedAt: string
}

interface StagedNewWraps {
  kdfSaltHex: string
  kdfMemoryKiB: number
  kdfIterations: number
  kdfParallelism: number
  masterWrappedKeyHex: string
  masterWrapIvHex: string
  recoveryHkdfSaltHex: string
  recoveryWrappedKeyHex: string
  recoveryWrapIvHex: string
  newRecoveryKeyFormatted: string
  newKekRaw: Uint8Array
}

export function RecoveryWizard({
  user,
  onCancel,
  onComplete,
}: RecoveryWizardProps) {
  const { config, refreshConfig, setSessionUnlocked } = useVault()

  const [step, setStep] = useState<"enter-key" | "new-password" | "confirm-new-key">("enter-key")
  const [recoveryKeyInput, setRecoveryKeyInput] = useState("")
  const [isVerifyingKey, setIsVerifyingKey] = useState(false)
  const [stagedRecovery, setStagedRecovery] = useState<StagedRecoveryData | null>(null)

  const [newPassword, setNewPassword] = useState("")
  const [confirmNewPassword, setConfirmNewPassword] = useState("")
  const [isDerivingNewWraps, setIsDerivingNewWraps] = useState(false)
  const [stagedNewWraps, setStagedNewWraps] = useState<StagedNewWraps | null>(null)

  const [confirmationInput, setConfirmationInput] = useState("")
  const [isPending, startTransition] = useTransition()

  // Step 1: Verify recovery key & unwrap VK as extractable
  async function handleVerifyRecoveryKey(e: React.FormEvent) {
    e.preventDefault()
    if (!recoveryKeyInput || isVerifyingKey) return

    setIsVerifyingKey(true)
    try {
      let activeConfig = config
      if (!activeConfig) {
        activeConfig = await refreshConfig()
      }
      if (!activeConfig) {
        throw new Error("Vault configuration not found on server")
      }

      // 1. Parse and verify Crockford base32 + 24-bit SHA-256 checksum
      const entropy = await parseRecoveryKey(recoveryKeyInput)

      // 2. Derive KEK_r using stored recoveryHkdfSalt
      const recoveryHkdfSalt = hexToBytes(activeConfig.recoveryHkdfSalt)
      const kek_r_bytes = await deriveRecoveryKek(entropy, recoveryHkdfSalt)
      const kek_r = await importKek(kek_r_bytes)

      // 3. Unwrap VK as extractable so we can re-wrap it under new password & key
      const recoveryWrappedKey = hexToBytes(activeConfig.recoveryWrappedKey)
      const recoveryWrapIv = hexToBytes(activeConfig.recoveryWrapIv)

      const vk = await unwrapVaultKey({
        wrappedKey: recoveryWrappedKey,
        iv: recoveryWrapIv,
        kek: kek_r,
        mode: "recovery",
        userId: user.id,
        extractable: true,
      })

      setStagedRecovery({
        vk,
        oldConfigUpdatedAt: activeConfig.updatedAt,
      })

      toast.success("Recovery key verified! Please choose a new master password.")
      setStep("new-password")
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to verify recovery key"
      toast.error(msg)
    } finally {
      setIsVerifyingKey(false)
    }
  }

  // Step 2: Validate new password, re-wrap VK under new KEK_m and new KEK_r
  const strength: PasswordStrengthResult = evaluatePasswordStrength(newPassword, [
    user.email,
    user.name || "",
  ])
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmNewPassword
  const isNewPasswordValid =
    newPassword.length >= 12 && passwordsMatch && strength.score >= 3

  async function handlePrepareNewWraps() {
    if (!stagedRecovery || !isNewPasswordValid) return

    setIsDerivingNewWraps(true)
    try {
      const kdfSalt = crypto.getRandomValues(new Uint8Array(16))
      const kdfMemoryKiB = 65536
      const kdfIterations = 3
      const kdfParallelism = 1

      // Derive new KEK_m
      const newKekRaw = await deriveKeyWithWorker({
        password: newPassword,
        salt: kdfSalt,
        iterations: kdfIterations,
        memorySize: kdfMemoryKiB,
        parallelism: kdfParallelism,
        hashLength: 32,
      })
      const newKek_m = await importKek(newKekRaw)

      // Wrap VK under new master password
      const newMasterWrap = await wrapVaultKey(
        stagedRecovery.vk,
        newKek_m,
        "master",
        user.id
      )

      // Issue NEW recovery key (old key is retired)
      const { formatted: newRecoveryKeyFormatted, entropy: newRecoveryEntropy } =
        await generateRecoveryKey()

      const newRecoveryHkdfSalt = crypto.getRandomValues(new Uint8Array(32))
      const newKek_r_bytes = await deriveRecoveryKek(
        newRecoveryEntropy,
        newRecoveryHkdfSalt
      )
      const newKek_r = await importKek(newKek_r_bytes)

      const newRecoveryWrap = await wrapVaultKey(
        stagedRecovery.vk,
        newKek_r,
        "recovery",
        user.id
      )

      setStagedNewWraps({
        kdfSaltHex: bytesToHex(kdfSalt),
        kdfMemoryKiB,
        kdfIterations,
        kdfParallelism,
        masterWrappedKeyHex: bytesToHex(newMasterWrap.wrappedKey),
        masterWrapIvHex: bytesToHex(newMasterWrap.iv),
        recoveryHkdfSaltHex: bytesToHex(newRecoveryHkdfSalt),
        recoveryWrappedKeyHex: bytesToHex(newRecoveryWrap.wrappedKey),
        recoveryWrapIvHex: bytesToHex(newRecoveryWrap.iv),
        newRecoveryKeyFormatted,
        newKekRaw,
      })

      setStep("confirm-new-key")
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to derive new keys"
      toast.error(msg)
    } finally {
      setIsDerivingNewWraps(false)
    }
  }

  // Step 3: Confirm new recovery key before submitting
  const lastGroup = stagedNewWraps
    ? extractLastGroup(stagedNewWraps.newRecoveryKeyFormatted)
    : ""
  const isConfirmed =
    confirmationInput.trim().toUpperCase() === lastGroup.toUpperCase()

  function handleCompleteRecovery() {
    if (!stagedRecovery || !stagedNewWraps || !isConfirmed) return

    startTransition(async () => {
      try {
        const payload = {
          kdfSalt: stagedNewWraps.kdfSaltHex,
          kdfAlgorithm: "argon2id",
          kdfMemoryKiB: stagedNewWraps.kdfMemoryKiB,
          kdfIterations: stagedNewWraps.kdfIterations,
          kdfParallelism: stagedNewWraps.kdfParallelism,
          masterWrappedKey: stagedNewWraps.masterWrappedKeyHex,
          masterWrapIv: stagedNewWraps.masterWrapIvHex,
          recoveryHkdfSalt: stagedNewWraps.recoveryHkdfSaltHex,
          recoveryWrappedKey: stagedNewWraps.recoveryWrappedKeyHex,
          recoveryWrapIv: stagedNewWraps.recoveryWrapIvHex,
          expectedUpdatedAt: stagedRecovery.oldConfigUpdatedAt,
        }

        const res = await fetch("/api/vault/recover", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })

        if (!res.ok) {
          const err = await res.json()
          throw new Error(err.error || "Failed to commit recovery to server")
        }

        const resData = await res.json()

        // Unwrap session VK as non-extractable
        const kek = await importKek(stagedNewWraps.newKekRaw)
        const sessionVk = await unwrapVaultKey({
          wrappedKey: hexToBytes(stagedNewWraps.masterWrappedKeyHex),
          iv: hexToBytes(stagedNewWraps.masterWrapIvHex),
          kek,
          mode: "master",
          userId: user.id,
          extractable: false,
        })

        toast.success("Vault recovered successfully with new credentials!")

        setSessionUnlocked(sessionVk, {
          ...payload,
          autoLockMinutes: config?.autoLockMinutes ?? 5,
          updatedAt: resData.updatedAt,
          vaultKeyVersion: config?.vaultKeyVersion ?? 1,
          userId: user.id,
        })
        onComplete?.()
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Recovery failed"
        toast.error(msg)
      }
    })
  }

  function handleCopyNewRecoveryKey() {
    if (!stagedNewWraps) return
    navigator.clipboard.writeText(stagedNewWraps.newRecoveryKeyFormatted)
    toast.success("New recovery key copied to clipboard")
  }

  function handleDownloadNewRecoveryKey() {
    if (!stagedNewWraps) return
    const text = [
      "CIPHER VAULT RECOVERY KEY (NEW)",
      "===============================",
      "",
      `Account: ${user.email}`,
      `Generated: ${new Date().toISOString()}`,
      "",
      `New Recovery Key: ${stagedNewWraps.newRecoveryKeyFormatted}`,
      "",
      "IMPORTANT:",
      "- Your old recovery key has been permanently invalidated.",
      "- This is the ONLY copy of your new recovery key.",
      "- Cipher does not store this key anywhere on the server.",
      "- Keep this file in a safe, offline location.",
    ].join("\n")

    const blob = new Blob([text], { type: "text/plain" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `cipher-recovery-key-${user.email}.txt`
    a.click()
    URL.revokeObjectURL(url)
    toast.success("New recovery key downloaded")
  }

  if (step === "enter-key") {
    return (
      <div className="auth-shell">
        <div className="auth-form">
          <div className="cl-progress">
            <i data-on="1" />
            <i />
            <i />
          </div>
          <div className="cl-stamp">Step 1 of 3 · Recovery</div>
          <h3 className="auth-title">Recover Vault</h3>
          <p className="auth-lede">
            Enter your 56-character recovery key to unwrap your vault key and
            set a new master password.
          </p>

          <form onSubmit={handleVerifyRecoveryKey} className="max-w-[460px]">
            <div className="cl-field">
              <label className="cl-label" htmlFor="recovery-key-input">
                Recovery Key
              </label>
              <input
                id="recovery-key-input"
                type="text"
                placeholder="XXXX-XXXX-XXXX-..."
                value={recoveryKeyInput}
                onChange={(e) => setRecoveryKeyInput(e.target.value)}
                className="cl-input uppercase"
                disabled={isVerifyingKey}
                autoFocus
              />
              <p className="cl-help">
                Hyphens and spacing are optional. Common typos (O/0, I/1, L/1)
                are automatically corrected.
              </p>
            </div>

            <button
              type="submit"
              className="cl-btn-solid"
              disabled={!recoveryKeyInput.trim() || isVerifyingKey}
            >
              {isVerifyingKey ? "Verifying..." : "Verify Recovery Key"}
            </button>

            {onCancel && (
              <p className="cl-alt">
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={isVerifyingKey}
                  className="cl-link border-0 bg-transparent p-0 font-mono text-[10px] tracking-[.08em] uppercase text-[var(--ink-3)]"
                >
                  Back to Master Password
                </button>
              </p>
            )}
          </form>
        </div>

        <aside className="auth-side">
          <div className="cl-stamp">Re-wrap only</div>
          <dl className="cl-info-dl">
            <div>
              <span>Entries</span>
              <span>Byte-identical, untouched</span>
            </div>
            <div>
              <span>Old recovery key</span>
              <span>Destroyed on commit</span>
            </div>
            <div>
              <span>Derivation</span>
              <span>HKDF-SHA256</span>
            </div>
          </dl>
        </aside>
      </div>
    )
  }

  if (step === "new-password") {
    return (
      <div className="auth-shell">
        <div className="auth-form">
          <div className="cl-progress">
            <i data-on="1" />
            <i data-on="1" />
            <i />
          </div>
          <div className="cl-stamp">Step 2 of 3 · New master password</div>
          <h3 className="auth-title">Set New Master Password</h3>
          <p className="auth-lede">
            Your recovery key was verified. Set a new master password for your
            vault.
          </p>

          <div className="max-w-[460px]">
            <div className="cl-notice">
              <b>Important</b>
              Your previous master password will be replaced. A new recovery key
              will also be generated.
            </div>

            <div className="cl-field">
              <label className="cl-label" htmlFor="new-master-password">
                New Master Password (min. 12 characters)
              </label>
              <input
                id="new-master-password"
                className="cl-input"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new master password"
              />
              {newPassword.length > 0 && (
                <div>
                  <div className="cl-meter">
                    {[0, 1, 2, 3].map((level) => (
                      <i
                        key={level}
                        data-on={
                          strength.score > level
                            ? strength.score >= 3
                              ? "1"
                              : "2"
                            : undefined
                        }
                      />
                    ))}
                  </div>
                  <p className={`cl-help${strength.score < 3 || newPassword.length < 12 ? " warn" : ""}`}>
                    {strength.score === 0 && "Very Weak"}
                    {strength.score === 1 && "Weak"}
                    {strength.score === 2 && "Fair"}
                    {strength.score === 3 && "Strong"}
                    {strength.score === 4 && "Very Strong"}
                    {" · zxcvbn score " + strength.score + " of 4"}
                    {newPassword.length < 12
                      ? " — Minimum 12 characters required."
                      : strength.score < 3
                        ? ` — Minimum score of 3 required. ${strength.warning || "Use a longer passphrase with varied words."}`
                        : ""}
                  </p>
                </div>
              )}
            </div>

            <div className="cl-field">
              <label className="cl-label" htmlFor="confirm-new-master-password">
                Confirm New Password
              </label>
              <input
                id="confirm-new-master-password"
                className="cl-input"
                type="password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Confirm new master password"
              />
              {confirmNewPassword.length > 0 && !passwordsMatch && (
                <p className="cl-err">Passwords do not match</p>
              )}
            </div>

            <button
              type="button"
              className="cl-btn-solid"
              disabled={!isNewPasswordValid || isDerivingNewWraps}
              onClick={handlePrepareNewWraps}
            >
              {isDerivingNewWraps
                ? "Generating New Keys..."
                : "Continue to New Recovery Key"}
            </button>

            <p className="cl-alt">
              <button
                type="button"
                onClick={() => setStep("enter-key")}
                disabled={isDerivingNewWraps}
                className="cl-link border-0 bg-transparent p-0 font-mono text-[10px] tracking-[.08em] uppercase text-[var(--ink-3)]"
              >
                Back
              </button>
            </p>
          </div>
        </div>

        <aside className="auth-side">
          <div className="cl-stamp">KDF parameters</div>
          <dl className="cl-info-dl">
            <div>
              <span>Argon2id</span>
              <span>m 65536 KiB · t 3 · p 1</span>
            </div>
            <div>
              <span>Vault key</span>
              <span>Re-wrapped, unchanged</span>
            </div>
          </dl>
        </aside>
      </div>
    )
  }

  // Step 3: Show & confirm new recovery key before submitting to server
  return (
    <div className="auth-shell">
      <div className="auth-form">
        <div className="cl-progress">
          <i data-on="1" />
          <i data-on="1" />
          <i data-on="1" />
        </div>
        <div className="cl-stamp">Step 3 of 3 · Shown once</div>
        <h3 className="auth-title">Save Your NEW Recovery Key</h3>
        <p className="auth-lede">
          Your old recovery key has been invalidated. You MUST save this new key
          now.
        </p>

        <div className="max-w-[460px]">
          <div className="cl-keybox font-mono select-all">
            {stagedNewWraps?.newRecoveryKeyFormatted}
          </div>

          <div className="cl-btn-pair">
            <button
              type="button"
              className="cl-btn-line"
              onClick={handleCopyNewRecoveryKey}
            >
              Copy Key
            </button>
            <button
              type="button"
              className="cl-btn-line"
              onClick={handleDownloadNewRecoveryKey}
            >
              Download .txt
            </button>
          </div>

          <div className="cl-field">
            <label className="cl-label" htmlFor="confirm-new-recovery">
              Confirm by typing the last 4 characters ({lastGroup}):
            </label>
            <input
              id="confirm-new-recovery"
              type="text"
              maxLength={4}
              value={confirmationInput}
              onChange={(e) => setConfirmationInput(e.target.value.toUpperCase())}
              placeholder={lastGroup}
              className="cl-input text-center tracking-widest uppercase"
            />
          </div>

          <button
            type="button"
            className="cl-btn-solid"
            disabled={!isConfirmed || isPending}
            onClick={handleCompleteRecovery}
          >
            {isPending ? "Restoring Vault..." : "Complete Vault Recovery"}
          </button>

          <p className="cl-alt">
            <button
              type="button"
              disabled={isPending}
              onClick={() => setStep("new-password")}
              className="cl-link border-0 bg-transparent p-0 font-mono text-[10px] tracking-[.08em] uppercase text-[var(--ink-3)]"
            >
              Back
            </button>
          </p>
        </div>
      </div>

      <aside className="auth-side">
        <div className="cl-stamp">Atomic commit</div>
        <dl className="cl-info-dl">
          <div>
            <span>Old key</span>
            <span>Invalidated in same request</span>
          </div>
          <div>
            <span>Entries</span>
            <span>Untouched</span>
          </div>
        </dl>
      </aside>
    </div>
  )
}

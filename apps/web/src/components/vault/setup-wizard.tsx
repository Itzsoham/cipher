"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import {
  generateVaultKey,
  wrapVaultKey,
  deriveRecoveryKek,
  unwrapVaultKey,
  importKek,
} from "@cipher/crypto"
import { useVault } from "@/hooks/use-vault"
import {
  evaluatePasswordStrength,
  type PasswordStrengthResult,
} from "@/lib/vault/password-strength"
import {
  generateRecoveryKey,
  extractLastGroup,
} from "@/lib/vault/recovery-key"
import { deriveKeyWithWorker } from "@/lib/vault/worker-client"
import { bytesToHex } from "@/lib/vault/hex"

interface SetupWizardProps {
  user: {
    id: string
    email: string
    name?: string | null
  }
}

interface GeneratedVaultData {
  kdfSaltHex: string
  kdfMemoryKiB: number
  kdfIterations: number
  kdfParallelism: number
  masterWrappedKeyHex: string
  masterWrapIvHex: string
  recoveryHkdfSaltHex: string
  recoveryWrappedKeyHex: string
  recoveryWrapIvHex: string
  recoveryKeyFormatted: string
  kekRaw: Uint8Array
}

export function SetupWizard({ user }: SetupWizardProps) {
  const { setSessionUnlocked } = useVault()

  const [step, setStep] = useState<"password" | "recovery">("password")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [confirmationInput, setConfirmationInput] = useState("")
  const [isGenerating, setIsGenerating] = useState(false)
  const [isPending, startTransition] = useTransition()

  const [generatedData, setGeneratedData] = useState<GeneratedVaultData | null>(null)

  const strength: PasswordStrengthResult = evaluatePasswordStrength(password, [
    user.email,
    user.name || "",
  ])

  const passwordsMatch = password.length > 0 && password === confirmPassword
  const isPasswordValid =
    password.length >= 12 && passwordsMatch && strength.score >= 3

  // Step 1 -> Step 2: Generate keys in memory and display recovery key
  async function handleProceedToRecovery() {
    if (!isPasswordValid) return

    setIsGenerating(true)
    try {
      // 1. Generate 16-byte random KDF salt
      const salt = crypto.getRandomValues(new Uint8Array(16))
      const kdfMemoryKiB = 65536 // 64 MiB (S4 floor)
      const kdfIterations = 3
      const kdfParallelism = 1

      // 2. Derive KEK_m in worker
      const kekRaw = await deriveKeyWithWorker({
        password,
        salt,
        iterations: kdfIterations,
        memorySize: kdfMemoryKiB,
        parallelism: kdfParallelism,
        hashLength: 32,
      })
      const kek_m = await importKek(kekRaw)

      // 3. Generate extractable Vault Key
      const vk = await generateVaultKey()

      // 4. Wrap VK under KEK_m
      const masterWrap = await wrapVaultKey(vk, kek_m, "master", user.id)

      // 5. Generate recovery key (32 bytes entropy + 3-byte checksum)
      const { formatted: recoveryKeyFormatted, entropy: recoveryEntropy } =
        await generateRecoveryKey()

      // 6. Derive KEK_r via HKDF-SHA256 with fresh 32-byte salt
      const recoveryHkdfSalt = crypto.getRandomValues(new Uint8Array(32))
      const kek_r_bytes = await deriveRecoveryKek(recoveryEntropy, recoveryHkdfSalt)
      const kek_r = await importKek(kek_r_bytes)

      // 7. Wrap VK under KEK_r
      const recoveryWrap = await wrapVaultKey(vk, kek_r, "recovery", user.id)

      setGeneratedData({
        kdfSaltHex: bytesToHex(salt),
        kdfMemoryKiB,
        kdfIterations,
        kdfParallelism,
        masterWrappedKeyHex: bytesToHex(masterWrap.wrappedKey),
        masterWrapIvHex: bytesToHex(masterWrap.iv),
        recoveryHkdfSaltHex: bytesToHex(recoveryHkdfSalt),
        recoveryWrappedKeyHex: bytesToHex(recoveryWrap.wrappedKey),
        recoveryWrapIvHex: bytesToHex(recoveryWrap.iv),
        recoveryKeyFormatted,
        kekRaw,
      })

      setStep("recovery")
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to generate vault keys"
      toast.error(msg)
    } finally {
      setIsGenerating(false)
    }
  }

  // Step 2 -> Commit: User has confirmed last group of recovery key
  const lastGroup = generatedData
    ? extractLastGroup(generatedData.recoveryKeyFormatted)
    : ""
  const isConfirmed =
    confirmationInput.trim().toUpperCase() === lastGroup.toUpperCase()

  function handleCompleteSetup() {
    if (!generatedData || !isConfirmed) return

    startTransition(async () => {
      try {
        const payload = {
          kdfSalt: generatedData.kdfSaltHex,
          kdfAlgorithm: "argon2id",
          kdfMemoryKiB: generatedData.kdfMemoryKiB,
          kdfIterations: generatedData.kdfIterations,
          kdfParallelism: generatedData.kdfParallelism,
          masterWrappedKey: generatedData.masterWrappedKeyHex,
          masterWrapIv: generatedData.masterWrapIvHex,
          recoveryHkdfSalt: generatedData.recoveryHkdfSaltHex,
          recoveryWrappedKey: generatedData.recoveryWrappedKeyHex,
          recoveryWrapIv: generatedData.recoveryWrapIvHex,
          autoLockMinutes: 5,
        }

        const res = await fetch("/api/vault/setup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })

        if (!res.ok) {
          const err = await res.json()
          throw new Error(err.error || "Failed to save vault setup")
        }

        const resData = await res.json()

        // Unwrap session VK as non-extractable
        const kek = await importKek(generatedData.kekRaw)
        const sessionVk = await unwrapVaultKey({
          wrappedKey: new Uint8Array(
            generatedData.masterWrappedKeyHex
              .match(/../g)!
              .map((b) => parseInt(b, 16))
          ),
          iv: new Uint8Array(
            generatedData.masterWrapIvHex
              .match(/../g)!
              .map((b) => parseInt(b, 16))
          ),
          kek,
          mode: "master",
          userId: user.id,
          extractable: false,
        })

        toast.success("Vault created successfully!")

        setSessionUnlocked(sessionVk, {
          ...payload,
          updatedAt: resData.updatedAt,
          vaultKeyVersion: 1,
          userId: user.id,
        })
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Failed to complete setup"
        toast.error(msg)
      }
    })
  }

  function handleCopyRecoveryKey() {
    if (!generatedData) return
    navigator.clipboard.writeText(generatedData.recoveryKeyFormatted)
    toast.success("Recovery key copied to clipboard")
  }

  function handleDownloadRecoveryKey() {
    if (!generatedData) return
    const text = [
      "CIPHER VAULT RECOVERY KEY",
      "=========================",
      "",
      `Account: ${user.email}`,
      `Generated: ${new Date().toISOString()}`,
      "",
      `Recovery Key: ${generatedData.recoveryKeyFormatted}`,
      "",
      "IMPORTANT:",
      "- This is the ONLY copy of your recovery key.",
      "- Cipher does not store this key anywhere on the server.",
      "- If you lose your master password, this key is the only way to recover your vault.",
      "- Keep this file in a safe, offline location.",
    ].join("\n")

    const blob = new Blob([text], { type: "text/plain" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `cipher-recovery-key-${user.email}.txt`
    a.click()
    URL.revokeObjectURL(url)
    toast.success("Recovery key downloaded")
  }

  if (step === "password") {
    return (
      <div className="auth-shell">
        <div className="auth-form">
          <div className="cl-progress">
            <i data-on="1" />
            <i />
          </div>
          <div className="cl-stamp">Step 1 of 2 · Argon2id</div>
          <h3 className="auth-title">Set Up Master Password</h3>
          <p className="auth-lede">
            Your master password protects all secrets in your vault. It never
            leaves this browser and there is no reset link for it.
          </p>

          <div className="max-w-[460px]">
            <div className="cl-notice">
              <b>Zero-Knowledge Security</b>
              Your master password <strong>must differ</strong> from your
              account login password. Cipher cannot recover or reset your master
              password.
            </div>

            <div className="cl-field">
              <label className="cl-label" htmlFor="master-password">
                Master Password (min. 12 characters)
              </label>
              <input
                id="master-password"
                className="cl-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a strong master password"
                autoComplete="new-password"
              />
              {password.length > 0 && (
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
                  <p
                    className={`cl-help${strength.score < 3 ? " warn" : ""}`}
                  >
                    {strength.score === 0 && "Very Weak"}
                    {strength.score === 1 && "Weak"}
                    {strength.score === 2 && "Fair"}
                    {strength.score === 3 && "Strong"}
                    {strength.score === 4 && "Very Strong"}
                    {" · zxcvbn score " + strength.score + " of 4"}
                    {strength.score < 3 &&
                      ` — Minimum score of 3 required. ${strength.warning || "Use a longer passphrase."}`}
                  </p>
                </div>
              )}
            </div>

            <div className="cl-field">
              <label className="cl-label" htmlFor="confirm-password">
                Confirm Master Password
              </label>
              <input
                id="confirm-password"
                className="cl-input"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm your master password"
                autoComplete="new-password"
              />
              {confirmPassword.length > 0 && !passwordsMatch && (
                <p className="cl-err">Passwords do not match</p>
              )}
            </div>

            <button
              type="button"
              className="cl-btn-solid"
              disabled={!isPasswordValid || isGenerating}
              onClick={handleProceedToRecovery}
            >
              {isGenerating ? "Deriving Keys..." : "Continue to Recovery Key"}
            </button>
          </div>
        </div>

        <aside className="auth-side">
          <div className="cl-stamp">What happens next</div>
          <dl className="cl-info-dl">
            <div>
              <span>Argon2id</span>
              <span>m 65536 KiB · t 3 · p 1</span>
            </div>
            <div>
              <span>Derived</span>
              <span>Wraps the vault key</span>
            </div>
            <div>
              <span>Vault key</span>
              <span>256 bit · random</span>
            </div>
            <div>
              <span>Wrong password</span>
              <span>Decryption fails, nothing to reset</span>
            </div>
          </dl>
          <div className="cl-foot">
            <span>Runs in a worker</span>
            <span>Floor and ceiling enforced</span>
          </div>
        </aside>
      </div>
    )
  }

  // Step 2: Show and Confirm Recovery Key BEFORE committing!
  return (
    <div className="auth-shell">
      <div className="auth-form">
        <div className="cl-progress">
          <i data-on="1" />
          <i data-on="1" />
        </div>
        <div className="cl-stamp">Step 2 of 2 · Shown once</div>
        <h3 className="auth-title">Save Your Recovery Key</h3>
        <p className="auth-lede">
          Write it on paper and store it away from this device. If you ever
          forget your master password, this recovery key is the ONLY way to
          regain access.
        </p>

        <div className="max-w-[460px]">
          <div className="cl-keybox font-mono select-all">
            {generatedData?.recoveryKeyFormatted}
          </div>

          <div className="cl-btn-pair">
            <button
              type="button"
              className="cl-btn-line"
              onClick={handleCopyRecoveryKey}
            >
              Copy Key
            </button>
            <button
              type="button"
              className="cl-btn-line"
              onClick={handleDownloadRecoveryKey}
            >
              Download .txt
            </button>
          </div>

          <div className="cl-notice">
            <b>One-Time Display</b>
            Cipher does not store this key anywhere. Save it in a secure
            offline location now.
          </div>

          <div className="cl-field">
            <label className="cl-label" htmlFor="confirm-recovery">
              Confirm by typing the last 4 characters ({lastGroup}):
            </label>
            <input
              id="confirm-recovery"
              type="text"
              maxLength={4}
              value={confirmationInput}
              onChange={(e) => setConfirmationInput(e.target.value.toUpperCase())}
              placeholder={lastGroup}
              className="cl-input text-center tracking-widest uppercase"
              autoComplete="off"
            />
            {confirmationInput.length > 0 && !isConfirmed && (
              <p className="cl-err text-center">
                Characters do not match the last group of your recovery key.
              </p>
            )}
          </div>

          <button
            type="button"
            className="cl-btn-solid"
            disabled={!isConfirmed || isPending}
            onClick={handleCompleteSetup}
          >
            {isPending ? "Creating Vault..." : "Complete Vault Setup"}
          </button>

          <p className="cl-alt">
            <button
              type="button"
              disabled={isPending}
              onClick={() => setStep("password")}
              className="cl-link border-0 bg-transparent p-0 font-mono text-[10px] tracking-[.08em] uppercase text-[var(--ink-3)]"
            >
              Back
            </button>
          </p>
        </div>
      </div>

      <aside className="auth-side">
        <div className="cl-stamp">After setup</div>
        <dl className="cl-info-dl">
          <div>
            <span>Recovery key</span>
            <span>Never stored in plain text</span>
          </div>
          <div>
            <span>Regenerated</span>
            <span>On every recovery</span>
          </div>
          <div>
            <span>Derivation</span>
            <span>HKDF-SHA256</span>
          </div>
          <div>
            <span>Entries</span>
            <span>Never re-encrypted</span>
          </div>
        </dl>
        <div className="cl-foot">
          <span>Only the wrap is re-made</span>
        </div>
      </aside>
    </div>
  )
}

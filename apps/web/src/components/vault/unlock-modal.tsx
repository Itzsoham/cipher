"use client"

import { useEffect, useState } from "react"
import { Fingerprint } from "lucide-react"
import { toast } from "sonner"
import { useVault } from "@/hooks/use-vault"
import {
  getBiometricStatus,
  isBiometricSupported,
  type BiometricStatus,
} from "@/lib/vault/biometric-unlock"

interface UnlockModalProps {
  onSwitchToRecovery?: () => void
}

export function UnlockModal({ onSwitchToRecovery }: UnlockModalProps) {
  const { config, unlockWithPassword, unlockWithBiometrics } = useVault()
  const [password, setPassword] = useState("")
  const [isUnlocking, setIsUnlocking] = useState(false)
  const [isBioUnlocking, setIsBioUnlocking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [bioStatus, setBioStatus] = useState<BiometricStatus>({
    enrolled: false,
  })
  const [bioSupported, setBioSupported] = useState(false)

  useEffect(() => {
    let active = true
    async function checkBio() {
      const supported = await isBiometricSupported()
      if (!active) return
      setBioSupported(supported)
      if (supported && config?.userId) {
        const status = await getBiometricStatus(config.userId)
        if (active) setBioStatus(status)
      }
    }
    void checkBio()
    return () => {
      active = false
    }
  }, [config?.userId])

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault()
    if (!password || isUnlocking || isBioUnlocking) return

    setIsUnlocking(true)
    setError(null)
    try {
      await unlockWithPassword(password)
      toast.success("Vault unlocked")
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to unlock vault"
      setError(msg)
      toast.error(msg)
    } finally {
      setIsUnlocking(false)
    }
  }

  async function handleBiometricUnlock() {
    if (isBioUnlocking || isUnlocking) return
    setIsBioUnlocking(true)
    setError(null)
    try {
      await unlockWithBiometrics()
      toast.success("Vault unlocked with biometrics")
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Biometric unlock failed"
      setError(msg)
      toast.error(msg)
      if (config?.userId) {
        const refreshed = await getBiometricStatus(config.userId)
        setBioStatus(refreshed)
      }
    } finally {
      setIsBioUnlocking(false)
    }
  }

  const busy = isUnlocking || isBioUnlocking

  return (
    <div className="auth-shell">
      <div className="auth-form">
        <div className="cl-stamp">Vault locked</div>
        <h3 className="auth-title">Unlock Your Vault</h3>
        <p className="auth-lede">
          {bioSupported && bioStatus.enrolled
            ? "Use your device passkey / biometrics for instant unlock, or enter your master password."
            : "Enter your master password to derive the wrapping key and decrypt your session Vault Key in this browser."}
        </p>

        {bioStatus.expired && (
          <div className="cl-notice max-w-[460px]">
            <b>48-hour biometric trust expired</b>
            Enter your master password to unlock. You can refresh biometric
            quick-unlock in Settings.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 max-w-[460px] border-l-2 p-3 font-mono text-[11px] leading-relaxed"
            style={{
              borderColor: "var(--accent)",
              background: "var(--surface)",
              color: "var(--accent-text)",
            }}
          >
            {error}
          </div>
        )}

        {bioSupported && bioStatus.enrolled && (
          <div className="mb-6 max-w-[460px] border-b border-[var(--hair)] pb-6">
            <button
              type="button"
              onClick={handleBiometricUnlock}
              disabled={busy}
              className="cl-btn-solid"
            >
              <Fingerprint className="size-4" />
              {isBioUnlocking
                ? "Verifying Biometrics..."
                : "Unlock with Passkey / Biometrics"}
            </button>
            <p className="cl-help">
              Trusted device session · expires in{" "}
              {bioStatus.remainingHours ?? 48}h
            </p>
          </div>
        )}

        <form onSubmit={handleUnlock} className="max-w-[460px]">
          <div className="cl-field">
            <label className="cl-label" htmlFor="unlock-password">
              Master Password
            </label>
            <input
              id="unlock-password"
              className="cl-input"
              type="password"
              placeholder="Enter master password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
              autoFocus={!(bioSupported && bioStatus.enrolled)}
              autoComplete="current-password"
            />
            <p className="cl-help">
              Never transmitted. Verified locally by the AES-256-GCM tag.
            </p>
          </div>

          <button
            type="submit"
            className={
              bioSupported && bioStatus.enrolled
                ? "cl-btn-line"
                : "cl-btn-solid"
            }
            disabled={!password || busy}
          >
            {isUnlocking ? "Unlocking Vault..." : "Unlock Vault"}
          </button>

          {onSwitchToRecovery && (
            <p className="cl-alt">
              <button
                type="button"
                className="cl-link border-0 bg-transparent p-0 font-mono text-[10px] tracking-[.08em] uppercase text-[var(--ink-3)]"
                onClick={onSwitchToRecovery}
                disabled={busy}
              >
                Forgot master password? Use recovery key
              </button>
            </p>
          )}
        </form>
      </div>

      <aside className="auth-side">
        <div className="cl-stamp">On lock</div>
        <dl className="cl-info-dl">
          <div>
            <span>Vault key</span>
            <span>Dropped from memory</span>
          </div>
          <div>
            <span>Entries &amp; index</span>
            <span>Purged</span>
          </div>
          <div>
            <span>Other tabs</span>
            <span>Synced via BroadcastChannel</span>
          </div>
          <div>
            <span>Quick unlock</span>
            <span>
              {bioSupported && bioStatus.enrolled
                ? `Active (${bioStatus.remainingHours ?? 48}h left)`
                : "Off on this device"}
            </span>
          </div>
        </dl>
        <div className="cl-foot">
          <span>Non-extractable CryptoKey</span>
          <span>No verifier stored</span>
        </div>
      </aside>
    </div>
  )
}

"use client"

import { useState } from "react"
import { toast } from "sonner"
import { useVault } from "@/hooks/use-vault"

interface UnlockModalProps {
  onSwitchToRecovery?: () => void
}

export function UnlockModal({ onSwitchToRecovery }: UnlockModalProps) {
  const { unlockWithPassword } = useVault()
  const [password, setPassword] = useState("")
  const [isUnlocking, setIsUnlocking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault()
    if (!password || isUnlocking) return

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

  return (
    <div className="auth-shell">
      <div className="auth-form">
        <div className="cl-stamp">Vault locked</div>
        <h3 className="auth-title">Unlock Your Vault</h3>
        <p className="auth-lede">
          Enter your master password to derive the wrapping key and decrypt your
          session Vault Key in this browser.
        </p>

        {error && (
          <div
            className="mb-4 border-l-2 p-3 font-mono text-[11px] leading-relaxed"
            style={{
              borderColor: "var(--accent)",
              background: "var(--surface)",
              color: "var(--accent-text)",
            }}
          >
            {error}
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
              disabled={isUnlocking}
              autoFocus
              autoComplete="current-password"
            />
            <p className="cl-help">
              Never transmitted. Verified locally by the AES-256-GCM tag.
            </p>
          </div>

          <button
            type="submit"
            className="cl-btn-solid"
            disabled={!password || isUnlocking}
          >
            {isUnlocking ? "Unlocking Vault..." : "Unlock Vault"}
          </button>

          {onSwitchToRecovery && (
            <p className="cl-alt">
              <button
                type="button"
                className="cl-link border-0 bg-transparent p-0 font-mono text-[10px] tracking-[.08em] uppercase text-[var(--ink-3)]"
                onClick={onSwitchToRecovery}
                disabled={isUnlocking}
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
            <span>KDF</span>
            <span>Argon2id · Worker</span>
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

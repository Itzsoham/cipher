"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { useVault } from "@/hooks/use-vault"
import { ChangePasswordModal } from "@/components/vault/change-password-modal"
import { RegenerateRecoveryModal } from "@/components/vault/regenerate-recovery-modal"
import { ExportModal } from "@/components/vault/export-modal"
import { ImportModal } from "@/components/vault/import-modal"
import { BiometricSettingsCard } from "@/components/vault/biometric-settings-card"
import { authClient } from "@/lib/auth-client"

export default function VaultSettingsPage() {
  const { status, autoLockMinutes, updateAutoLockMinutes } = useVault()
  const { data: session } = authClient.useSession()
  const [selectedMinutes, setSelectedMinutes] = useState<number>(autoLockMinutes)
  const [isUpdatingTimeout, setIsUpdatingTimeout] = useState(false)

  useEffect(() => {
    setSelectedMinutes(autoLockMinutes)
  }, [autoLockMinutes])

  if (status !== "unlocked") {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-8">
        <div>
          <Link
            href="/vault"
            className="mb-4 inline-flex items-center gap-1.5 border border-[var(--hair)] px-3 py-1.5 font-mono text-[9.5px] tracking-[.14em] uppercase text-[var(--ink-2)] no-underline transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
          >
            ← Back to Vault
          </Link>
          <div className="cl-stamp">Vault settings</div>
          <h1 className="mt-1 text-[24px] font-extrabold tracking-[-0.035em] uppercase">
            Vault Settings
          </h1>
          <p className="mt-1 text-[13px] text-[var(--ink-2)]">
            Manage your master password, recovery key, and auto-lock
            preferences.
          </p>
        </div>

        <div className="cl-notice">
          <b>Vault is Locked</b>
          Your vault must be unlocked to modify vault security settings.
        </div>

        <Link
          href="/vault"
          className="inline-block bg-[var(--ink)] px-5 py-3 font-mono text-[10.5px] tracking-[.16em] uppercase text-[var(--paper)] no-underline transition-colors hover:bg-[var(--accent)]"
        >
          Return to Vault to Unlock
        </Link>
      </div>
    )
  }

  async function handleSaveTimeout() {
    setIsUpdatingTimeout(true)
    try {
      await updateAutoLockMinutes(selectedMinutes)
      toast.success("Auto-lock timeout updated")
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to update timeout"
      toast.error(msg)
    } finally {
      setIsUpdatingTimeout(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-8">
      <div>
        <Link
          href="/vault"
          className="mb-4 inline-flex items-center gap-1.5 border border-[var(--hair)] px-3 py-1.5 font-mono text-[9.5px] tracking-[.14em] uppercase text-[var(--ink-2)] no-underline transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
        >
          ← Back to Vault
        </Link>
        <div className="cl-stamp">Configuration &amp; disaster recovery</div>
        <h1 className="mt-1 text-[26px] font-extrabold tracking-[-0.035em] uppercase">
          Vault Settings
        </h1>
        <p className="mt-1 text-[13px] text-[var(--ink-2)]">
          Manage your master password, recovery key, auto-lock timer, and
          encrypted backups.
        </p>
      </div>

      <div className="border-t-2 border-[var(--line)]">
        {/* Auto-Lock Settings */}
        <div className="border-b border-[var(--hair)] py-6">
          <div className="cl-stamp">Session timer</div>
          <h2 className="text-[15px] font-extrabold tracking-[-0.01em] uppercase">
            Auto-Lock Timeout
          </h2>
          <p className="mt-1 text-[13px] text-[var(--ink-2)]">
            Automatically lock your vault after inactivity across any open tab.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {[1, 5, 10, 15, 30].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setSelectedMinutes(mins)}
                className={`border px-3.5 py-2 font-mono text-[10px] tracking-[.14em] uppercase transition-colors ${
                  selectedMinutes === mins
                    ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                    : "border-[var(--hair)] text-[var(--ink-2)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
                }`}
              >
                {mins} {mins === 1 ? "Minute" : "Minutes"}
              </button>
            ))}
          </div>
          {selectedMinutes !== autoLockMinutes && (
            <button
              type="button"
              onClick={handleSaveTimeout}
              disabled={isUpdatingTimeout}
              className="mt-4 bg-[var(--ink)] px-4 py-2 font-mono text-[10px] tracking-[.16em] uppercase text-[var(--paper)] transition-colors hover:bg-[var(--accent)] disabled:opacity-50"
            >
              {isUpdatingTimeout ? "Saving..." : "Save Timeout Preference"}
            </button>
          )}
        </div>

        {/* Passkey / Biometric Quick-Unlock */}
        <div className="border-b border-[var(--hair)] py-6">
          <div className="cl-stamp">Trusted device · 48h TTL</div>
          <h2 className="text-[15px] font-extrabold tracking-[-0.01em] uppercase">
            Passkey / Biometric Quick-Unlock
          </h2>
          <p className="mt-1 mb-4 text-[13px] text-[var(--ink-2)]">
            Unlock this vault on this device using Windows Hello, Touch ID, or
            Face ID (WebAuthn PRF). Falls back to your Master Password after 48
            hours or on new devices.
          </p>
          <BiometricSettingsCard userEmail={session?.user?.email ?? ""} />
        </div>

        {/* Master Password Management */}
        <div className="border-b border-[var(--hair)] py-6">
          <div className="cl-stamp">Key wrapping</div>
          <h2 className="text-[15px] font-extrabold tracking-[-0.01em] uppercase">
            Master Password
          </h2>
          <p className="mt-1 mb-4 text-[13px] text-[var(--ink-2)]">
            Change your vault master password. Re-wraps your Vault Key without
            re-encrypting any stored data.
          </p>
          <ChangePasswordModal />
        </div>

        {/* Recovery Key Management */}
        <div className="border-b border-[var(--hair)] py-6">
          <div className="cl-stamp">Offline fallback</div>
          <h2 className="text-[15px] font-extrabold tracking-[-0.01em] uppercase">
            Recovery Key
          </h2>
          <p className="mt-1 mb-4 text-[13px] text-[var(--ink-2)]">
            Your 56-character recovery key is the only fallback if you forget
            your master password.
          </p>
          <div className="cl-notice">
            <b>Zero-Knowledge Architecture</b>
            Cipher <strong>never stores your recovery key</strong>. If you lost
            your copy, regenerate a new one below while your vault is unlocked.
          </div>
          <RegenerateRecoveryModal />
        </div>

        {/* Backup & Disaster Recovery */}
        <div className="border-b border-[var(--hair)] py-6">
          <div className="cl-stamp">Phase 6 · .cipher archive</div>
          <h2 className="text-[15px] font-extrabold tracking-[-0.01em] uppercase">
            Backup &amp; Disaster Recovery
          </h2>
          <p className="mt-1 mb-4 text-[13px] text-[var(--ink-2)]">
            Export a self-contained zero-knowledge backup of your entire vault,
            or restore from an existing backup archive.
          </p>
          <div className="flex flex-wrap gap-3">
            <ExportModal />
            <ImportModal />
          </div>
        </div>
      </div>
    </div>
  )
}

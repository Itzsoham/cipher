"use client"

import { useEffect, useState } from "react"
import { Fingerprint } from "lucide-react"
import { toast } from "sonner"
import { useVault } from "@/hooks/use-vault"
import {
  clearBiometricUnlock,
  enrollBiometricUnlock,
  getBiometricStatus,
  isBiometricSupported,
  type BiometricStatus,
} from "@/lib/vault/biometric-unlock"

export function BiometricSettingsCard({ userEmail }: { userEmail: string }) {
  const { config } = useVault()
  const [supported, setSupported] = useState<boolean | null>(null)
  const [bioStatus, setBioStatus] = useState<BiometricStatus>({
    enrolled: false,
  })
  const [masterPassword, setMasterPassword] = useState("")
  const [isEnrolling, setIsEnrolling] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    async function load() {
      const ok = await isBiometricSupported()
      if (!active) return
      setSupported(ok)
      if (ok && config?.userId) {
        const st = await getBiometricStatus(config.userId)
        if (active) setBioStatus(st)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [config?.userId])

  async function handleEnroll(e: React.FormEvent) {
    e.preventDefault()
    if (!config || !masterPassword || isEnrolling) return

    setIsEnrolling(true)
    setError(null)
    try {
      const status = await enrollBiometricUnlock({
        userId: config.userId,
        userEmail,
        masterPassword,
        config,
      })
      setBioStatus(status)
      setMasterPassword("")
      toast.success("Passkey / Biometric unlock enabled for 48 hours")
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to enable biometric unlock"
      setError(msg)
      toast.error(msg)
    } finally {
      setIsEnrolling(false)
    }
  }

  async function handleDisable() {
    if (!config?.userId) return
    await clearBiometricUnlock(config.userId)
    setBioStatus({ enrolled: false })
    toast.success("Biometric unlock removed from this device")
  }

  if (supported === null) {
    return (
      <p className="font-mono text-[10px] tracking-[.1em] uppercase text-[var(--ink-3)]">
        Checking device authenticator support...
      </p>
    )
  }

  if (!supported) {
    return (
      <div className="cl-notice">
        <b>Not available on this browser/device</b>
        No platform biometric / passkey authenticator was detected. Master
        password unlock remains active.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {bioStatus.enrolled ? (
        <div className="space-y-3 border border-[var(--hair)] bg-[var(--well)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[10.5px] tracking-[.12em] uppercase">
              <Fingerprint className="size-4" />
              <span>Active on this device</span>
            </div>
            <span className="font-mono text-[9.5px] tracking-[.1em] uppercase text-[var(--ink-3)]">
              Expires in {bioStatus.remainingHours ?? 48}h
            </span>
          </div>
          <p className="text-[12.5px] text-[var(--ink-2)]">
            Your Vault Key is wrapped under a WebAuthn PRF key stored locally in
            IndexedDB. After 48 hours (or on any new device), your Master
            Password is required again.
          </p>
          <button
            type="button"
            onClick={handleDisable}
            className="border border-[var(--ink)] px-3.5 py-2 font-mono text-[9.5px] tracking-[.14em] uppercase transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--paper)]"
          >
            Disable on This Device
          </button>
        </div>
      ) : (
        <form onSubmit={handleEnroll} className="max-w-md space-y-3">
          {error && (
            <div
              role="alert"
              className="border-l-2 p-3 font-mono text-[11px]"
              style={{
                borderColor: "var(--accent)",
                background: "var(--surface)",
                color: "var(--accent-text)",
              }}
            >
              {error}
            </div>
          )}
          <div className="cl-field mb-2">
            <label className="cl-label" htmlFor="bio-master-pw">
              Confirm Master Password to Enroll
            </label>
            <input
              id="bio-master-pw"
              type="password"
              className="cl-input"
              placeholder="Enter master password"
              value={masterPassword}
              onChange={(e) => setMasterPassword(e.target.value)}
              disabled={isEnrolling}
              autoComplete="current-password"
            />
          </div>
          <button
            type="submit"
            disabled={!masterPassword || isEnrolling}
            className="inline-flex items-center gap-2 bg-[var(--ink)] px-4 py-2.5 font-mono text-[10px] tracking-[.14em] uppercase text-[var(--paper)] transition-colors hover:bg-[var(--accent)] disabled:opacity-50"
          >
            <Fingerprint className="size-4" />
            {isEnrolling
              ? "Waiting for Passkey..."
              : "Enable Passkey / Biometric Unlock (48h)"}
          </button>
        </form>
      )}
    </div>
  )
}

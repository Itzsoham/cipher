"use client"

import { useState } from "react"
import { useVault } from "@/hooks/use-vault"
import { SetupWizard } from "@/components/vault/setup-wizard"
import { UnlockModal } from "@/components/vault/unlock-modal"
import { RecoveryWizard } from "@/components/vault/recovery-wizard"
import { VaultStatusBar } from "@/components/vault/vault-status-bar"
import { EntryDashboard } from "@/components/vault/entries/entry-dashboard"

interface VaultViewProps {
  user: {
    id: string
    email: string
    name?: string | null
  }
}

export function VaultView({ user }: VaultViewProps) {
  const { status, sessionVK } = useVault()
  const [showRecovery, setShowRecovery] = useState(false)

  if (status === "loading") {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 font-mono text-[10px] tracking-[.16em] uppercase text-[var(--ink-3)]">
        <span className="h-2 w-2 animate-pulse bg-[var(--ink)]" />
        <p>Connecting to secure vault...</p>
      </div>
    )
  }

  if (status === "uninitialized") {
    return (
      <div className="flex min-h-[calc(100svh-60px)] items-center justify-center bg-[var(--surface)] px-4 py-6">
        <SetupWizard user={user} />
      </div>
    )
  }

  if (status === "locked") {
    return (
      <div className="flex min-h-[calc(100svh-60px)] items-center justify-center bg-[var(--surface)] px-4 py-6">
        {showRecovery ? (
          <RecoveryWizard
            user={user}
            onCancel={() => setShowRecovery(false)}
            onComplete={() => setShowRecovery(false)}
          />
        ) : (
          <UnlockModal onSwitchToRecovery={() => setShowRecovery(true)} />
        )}
      </div>
    )
  }

  if (sessionVK) {
    return (
      <div>
        <VaultStatusBar />
        <EntryDashboard vk={sessionVK} userId={user.id} />
      </div>
    )
  }

  return (
    <div>
      <VaultStatusBar />
      <div className="border-b border-[var(--hair)] p-12 text-center">
        <p className="font-mono text-[10px] tracking-[.16em] uppercase text-[var(--ink-3)]">
          Vault Key active in memory
        </p>
      </div>
    </div>
  )
}

"use client"

import Link from "next/link"
import { useVault } from "@/hooks/use-vault"

export function VaultStatusBar() {
  const { status, autoLockMinutes, lockVault } = useVault()

  if (status !== "unlocked") return null

  return (
    <div
      style={{ borderBottom: "1px solid var(--hair)" }}
      className="flex flex-wrap items-center justify-between gap-4 bg-[var(--well)] px-6 py-2.5"
    >
      <div className="flex items-center gap-3 font-mono text-[10px] tracking-[.16em] uppercase">
        <span className="h-[7px] w-[7px] flex-none bg-[var(--ink)]" />
        <span data-testid="vault-unlocked-status" className="font-bold">
          Vault Unlocked
        </span>
        <span className="text-[var(--ink-3)]">
          Auto-lock {autoLockMinutes}:00 · all tabs
        </span>
      </div>

      <div className="flex items-center gap-2">
        <Link
          href="/vault/settings"
          className="border border-[var(--hair)] px-3 py-1.5 font-mono text-[10px] tracking-[.16em] uppercase text-[var(--ink-2)] no-underline transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
        >
          Settings
        </Link>
        <button
          type="button"
          onClick={lockVault}
          className="border border-[var(--ink)] bg-[var(--ink)] px-3 py-1.5 font-mono text-[10px] tracking-[.16em] uppercase text-[var(--paper)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent)]"
        >
          Lock Vault
        </button>
      </div>
    </div>
  )
}

"use client"

import { Search } from "lucide-react"
import { useVault } from "@/hooks/use-vault"

export function HeaderSearchButton() {
  const { status } = useVault()

  if (status !== "unlocked") return null

  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent("cipher:open-search"))}
      aria-label="Search vault"
      className="inline-flex items-center gap-2 border border-[var(--hair)] bg-[var(--well)] px-3 py-1.5 font-mono text-[10px] tracking-[.14em] uppercase text-[var(--ink-2)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
    >
      <Search className="size-3.5" />
      <span className="hidden sm:inline">Search</span>
      <kbd className="hidden border border-[var(--hair)] px-1 py-0.5 text-[8.5px] text-[var(--ink-3)] md:inline">
        Ctrl+K
      </kbd>
    </button>
  )
}

"use client"

import * as React from "react"
import { EntryProvider, useEntries } from "@/lib/vault/entry-store"
import { EntryDetail } from "./entry-detail"
import { EntryList } from "./entry-list"
import { PasswordGeneratorDialog } from "./password-generator-dialog"

function EntryDashboardInner() {
  const { selectedEntry } = useEntries()
  const [standaloneGeneratorOpen, setStandaloneGeneratorOpen] =
    React.useState(false)

  return (
    <div className="flex h-[calc(100vh-116px)] min-h-[540px] flex-col overflow-hidden bg-[var(--paper)]">
      {/* Top dashboard bar */}
      <div className="flex items-center justify-between border-b border-[var(--hair)] bg-[var(--surface)] px-6 py-2 font-mono text-[10px] tracking-[.14em] uppercase text-[var(--ink-3)]">
        <span>Zero-Knowledge Decrypted Vault Session</span>
        <button
          type="button"
          className="border border-[var(--hair)] bg-[var(--paper)] px-3 py-1 font-mono text-[9.5px] tracking-[.14em] uppercase text-[var(--ink)] transition-colors hover:border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)]"
          onClick={() => setStandaloneGeneratorOpen(true)}
        >
          Password Generator
        </button>
      </div>

      {/* Main Master-Detail View */}
      <div className="grid flex-1 grid-cols-1 overflow-hidden md:grid-cols-[340px_minmax(0,1fr)]">
        <div className="h-full overflow-hidden border-b border-[var(--hair)] md:border-r md:border-b-0">
          <EntryList />
        </div>
        <div className="h-full overflow-y-auto bg-[var(--paper)]">
          <EntryDetail key={selectedEntry?.id ?? "none"} entry={selectedEntry} />
        </div>
      </div>

      <PasswordGeneratorDialog
        open={standaloneGeneratorOpen}
        onOpenChange={setStandaloneGeneratorOpen}
      />
    </div>
  )
}

export interface EntryDashboardProps {
  vk: CryptoKey
  userId: string
}

export function EntryDashboard({ vk, userId }: EntryDashboardProps) {
  return (
    <EntryProvider vk={vk} userId={userId}>
      <EntryDashboardInner />
    </EntryProvider>
  )
}

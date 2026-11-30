"use client"

import * as React from "react"
import { X } from "lucide-react"
import { EntryProvider, useEntries } from "@/lib/vault/entry-store"
import { type EntryType } from "@/lib/vault/entry-types"
import { EntryDetail } from "./entry-detail"
import { EntryList } from "./entry-list"
import { PasswordGeneratorDialog } from "./password-generator-dialog"
import { SearchDialog } from "./search-dialog"

const BANNER_STORAGE_KEY = "cipher-hide-session-banner"
const bannerListeners = new Set<() => void>()

function subscribeBanner(listener: () => void) {
  bannerListeners.add(listener)
  return () => bannerListeners.delete(listener)
}

function getBannerSnapshot() {
  try {
    return window.localStorage.getItem(BANNER_STORAGE_KEY) !== "1"
  } catch {
    return true
  }
}

function getBannerServerSnapshot() {
  return false
}

function hideBannerPersisted() {
  try {
    window.localStorage.setItem(BANNER_STORAGE_KEY, "1")
  } catch {
    // Ignore storage errors
  }
  bannerListeners.forEach((l) => l())
}

function EntryDashboardInner() {
  const {
    entries,
    selectedEntry,
    filterType,
    setFilterType,
    titleCategories,
    filterTitle,
    setFilterTitle,
  } = useEntries()
  const [standaloneGeneratorOpen, setStandaloneGeneratorOpen] =
    React.useState(false)
  const [searchOpen, setSearchOpen] = React.useState(false)
  const [showFilters, setShowFilters] = React.useState(false)
  const showSessionBanner = React.useSyncExternalStore(
    subscribeBanner,
    getBannerSnapshot,
    getBannerServerSnapshot
  )

  // Open Search modal from header button or Ctrl+K / Cmd+K
  React.useEffect(() => {
    const onOpenSearch = () => setSearchOpen(true)
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setSearchOpen((prev) => !prev)
      }
    }
    window.addEventListener("cipher:open-search", onOpenSearch)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("cipher:open-search", onOpenSearch)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [])

  const counts = React.useMemo(() => {
    let password = 0
    let secure_note = 0
    let file = 0
    for (const e of entries) {
      if (e.type === "password") password += 1
      else if (e.type === "secure_note") secure_note += 1
      else if (e.type === "file") file += 1
    }
    return {
      all: entries.length,
      password,
      secure_note,
      file,
    }
  }, [entries])

  const typeTabs: Array<{ id: "all" | EntryType; label: string; count: number }> = [
    { id: "password", label: "Passwords", count: counts.password },
    { id: "secure_note", label: "Notes", count: counts.secure_note },
    { id: "file", label: "Files", count: counts.file },
    { id: "all", label: "All", count: counts.all },
  ]

  return (
    <div className="flex h-[calc(100vh-116px)] min-h-[540px] flex-col overflow-hidden bg-[var(--paper)]">
      {/* Top dashboard bar */}
      {showSessionBanner && (
        <div className="flex items-center justify-between border-b border-[var(--hair)] bg-[var(--surface)] px-6 py-2 font-mono text-[10px] tracking-[.14em] uppercase text-[var(--ink-3)]">
          <span>Zero-Knowledge Decrypted Vault Session</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="border border-[var(--hair)] bg-[var(--paper)] px-3 py-1 font-mono text-[9.5px] tracking-[.14em] uppercase text-[var(--ink)] transition-colors hover:border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)]"
              onClick={() => setStandaloneGeneratorOpen(true)}
            >
              Password Generator
            </button>
            <button
              type="button"
              onClick={hideBannerPersisted}
              aria-label="Hide session banner"
              title="Hide session banner"
              className="grid h-6 w-6 place-items-center border border-[var(--hair)] text-[var(--ink-3)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Cold Ledger View: optional Rail -> Ledger -> Detail */}
      <div
        className={`grid flex-1 grid-cols-1 overflow-hidden ${
          showFilters
            ? "md:grid-cols-[204px_336px_minmax(0,1fr)]"
            : "md:grid-cols-[336px_minmax(0,1fr)]"
        }`}
      >
        {/* Collapsible Left Rail for Type & Category Tabs */}
        {showFilters && (
          <aside className="flex overflow-x-auto border-b border-[var(--hair)] bg-[var(--paper)] md:flex-col md:overflow-y-auto md:border-r md:border-b-0 md:py-4">
            <div className="hidden px-4 pb-1.5 font-mono text-[9px] tracking-[.2em] uppercase text-[var(--ink-3)] md:block">
              Filter
            </div>
            <div className="flex md:flex-col">
              {typeTabs.map((tab) => {
                const active = filterType === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilterType(tab.id)}
                    className={`flex shrink-0 items-center justify-between gap-3 border-b-2 px-4 py-2 font-mono text-[10.5px] tracking-[.1em] uppercase whitespace-nowrap transition-colors md:w-full md:border-b-0 md:border-l-2 ${
                      active
                        ? "border-[var(--accent)] bg-[var(--surface)] text-[var(--ink)]"
                        : "border-transparent text-[var(--ink-2)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <i className="font-mono text-[9.5px] not-italic text-[var(--ink-3)]">
                      {tab.count}
                    </i>
                  </button>
                )
              })}
            </div>

            {titleCategories.length > 0 && (
              <div className="hidden md:mt-5 md:block">
                <div className="border-t border-[var(--hair)] px-4 pt-4 pb-1.5 font-mono text-[9px] tracking-[.2em] uppercase text-[var(--ink-3)]">
                  Categories
                </div>
                <button
                  type="button"
                  aria-pressed={filterTitle === null}
                  onClick={() => setFilterTitle(null)}
                  className={`flex w-full items-center justify-between gap-2 border-l-2 px-4 py-1.5 font-mono text-[10px] tracking-[.08em] uppercase transition-colors ${
                    filterTitle === null
                      ? "border-l-[var(--ink)] bg-[var(--surface)] text-[var(--ink)]"
                      : "border-l-transparent text-[var(--ink-3)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                  }`}
                >
                  <span>Any</span>
                </button>
                {titleCategories.map((cat) => {
                  const active =
                    filterTitle?.toLowerCase() === cat.title.toLowerCase()
                  return (
                    <button
                      key={cat.title}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFilterTitle(active ? null : cat.title)}
                      className={`flex w-full items-center justify-between gap-2 border-l-2 px-4 py-1.5 font-mono text-[10px] tracking-[.06em] uppercase transition-colors ${
                        active
                          ? "border-l-[var(--accent)] bg-[var(--surface)] text-[var(--ink)]"
                          : "border-l-transparent text-[var(--ink-2)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                      }`}
                    >
                      <span className="truncate">{cat.title}</span>
                      <i className="shrink-0 text-[9.5px] not-italic text-[var(--ink-3)]">
                        {cat.count}
                      </i>
                    </button>
                  )
                })}
              </div>
            )}

            <div className="mt-auto hidden border-t border-[var(--hair)] px-4 pt-4 font-mono text-[9.5px] leading-[1.9] tracking-[.06em] uppercase text-[var(--ink-3)] md:block">
              <div>AES-256-GCM</div>
              <div>Ctrl+K to search</div>
            </div>
          </aside>
        )}

        {/* Middle Ledger */}
        <div className="h-full overflow-hidden border-b border-[var(--hair)] md:border-r md:border-b-0">
          <EntryList
            showFilters={showFilters}
            onToggleFilters={() => setShowFilters((v) => !v)}
          />
        </div>

        {/* Right Detail */}
        <div className="h-full overflow-y-auto bg-[var(--paper)]">
          <EntryDetail key={selectedEntry?.id ?? "none"} entry={selectedEntry} />
        </div>
      </div>

      <PasswordGeneratorDialog
        open={standaloneGeneratorOpen}
        onOpenChange={setStandaloneGeneratorOpen}
      />
      <SearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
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

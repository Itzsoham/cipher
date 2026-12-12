"use client"

import * as React from "react"
import { Search, X } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@cipher/ui/components/dialog"
import { useEntries } from "@/lib/vault/entry-store"
import { isDecryptFailed } from "@/lib/vault/entry-types"
import { formatBytes } from "@/lib/vault/file-client"

interface SearchDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function SearchDialog({ open, onOpenChange }: SearchDialogProps) {
  const {
    entries,
    filterType,
    setFilterType,
    setFilterTitle,
    setSelectedId,
  } = useEntries()
  const [query, setQuery] = React.useState("")

  React.useEffect(() => {
    if (!open) setQuery("")
  }, [open])

  const results = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    const matched = entries.filter((entry) => {
      if (!q) return true
      if (isDecryptFailed(entry)) {
        return "could not decrypt".includes(q) || entry.type.includes(q)
      }
      if (entry.type === "password") {
        const d = entry.data
        return (
          d.title.toLowerCase().includes(q) ||
          Boolean(d.username && d.username.toLowerCase().includes(q)) ||
          Boolean(d.url && d.url.toLowerCase().includes(q)) ||
          Boolean(d.notes && d.notes.toLowerCase().includes(q)) ||
          Boolean(
            d.customFields?.some(
              (f) =>
                f.type === "text" &&
                (f.name.toLowerCase().includes(q) ||
                  f.value.toLowerCase().includes(q))
            )
          )
        )
      }
      if (entry.type === "secure_note") {
        const d = entry.data
        return (
          d.title.toLowerCase().includes(q) ||
          Boolean(d.category && d.category.toLowerCase().includes(q)) ||
          Boolean(d.text && d.text.toLowerCase().includes(q)) ||
          Boolean(
            d.customFields?.some(
              (f) =>
                f.type === "text" &&
                (f.name.toLowerCase().includes(q) ||
                  f.value.toLowerCase().includes(q))
            )
          )
        )
      }
      if (entry.type === "file") {
        const d = entry.data
        return (
          d.fileName.toLowerCase().includes(q) ||
          Boolean(d.notes && d.notes.toLowerCase().includes(q))
        )
      }
      return false
    })
    return matched.slice(0, 25)
  }, [entries, query])

  const handleSelect = (entryId: string, entryType: "password" | "secure_note" | "file") => {
    if (filterType !== "all" && filterType !== entryType) {
      setFilterType(entryType)
    }
    setFilterTitle(null)
    setSelectedId(entryId)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader className="border-b-2 border-[var(--line)] pb-3">
          <DialogTitle>Search Vault</DialogTitle>
          <DialogDescription className="font-mono text-[10px] tracking-[.08em] uppercase text-[var(--ink-3)]">
            In-memory search across titles, accounts, notes &amp; files
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex items-center gap-2 border border-[var(--ink)] bg-[var(--well)] px-3.5 py-2.5">
            <Search className="size-4 shrink-0 text-[var(--ink-3)]" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, usernames, notes..."
              spellCheck={false}
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent font-mono text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="text-[var(--ink-3)] hover:text-[var(--ink)]"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-[55vh] overflow-y-auto border border-[var(--hair)]">
            {results.length === 0 ? (
              <div className="p-6 text-center font-mono text-[10px] tracking-[.1em] uppercase text-[var(--ink-3)]">
                No entries found matching &ldquo;{query}&rdquo;
              </div>
            ) : (
              results.map((entry, idx) => {
                const failed = isDecryptFailed(entry)
                let title = "Damaged Entry"
                let subtitle = ""
                if (!failed) {
                  if (entry.type === "file") {
                    title = entry.data.fileName
                    subtitle = formatBytes(entry.data.fileSize)
                  } else if (entry.type === "password") {
                    title = entry.data.title
                    subtitle = entry.data.username || entry.data.url || ""
                  } else {
                    title = entry.data.title
                    subtitle = entry.data.category?.trim() || "Encrypted note"
                  }
                }
                const kindLabel =
                  entry.type === "password"
                    ? "Password"
                    : entry.type === "file"
                      ? "File"
                      : "Note"

                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleSelect(entry.id, entry.type)}
                    className="grid w-full grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-[var(--hair)] px-3.5 py-2.5 text-left transition-colors last:border-b-0 hover:bg-[var(--ink)] hover:text-[var(--paper)]"
                  >
                    <span className="font-mono text-[9.5px] text-[var(--ink-3)]">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="min-w-0">
                      <b className="block truncate text-[12.5px] font-bold">
                        {failed ? "Could Not Decrypt" : title}
                      </b>
                      {subtitle && (
                        <span className="block truncate font-mono text-[9.5px] text-[var(--ink-3)]">
                          {subtitle}
                        </span>
                      )}
                    </span>
                    <span
                      className={`font-mono text-[8.5px] tracking-[.14em] uppercase ${
                        entry.type === "file"
                          ? "text-[var(--accent-text)]"
                          : "text-[var(--ink-3)]"
                      }`}
                    >
                      {kindLabel}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

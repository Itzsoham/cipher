"use client"

import * as React from "react"
import { copyToClipboard } from "@/lib/vault/clipboard"
import { useEntries } from "@/lib/vault/entry-store"
import {
  type EntryType,
  isDecryptFailed,
} from "@/lib/vault/entry-types"
import { formatBytes } from "@/lib/vault/file-client"
import {
  CheckSquare,
  Copy,
  Loader2,
  Square,
  Trash2,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { EntryDialog } from "./entry-dialog"

export function EntryList() {
  const {
    filteredEntries,
    selectedId,
    setSelectedId,
    filterType,
    setFilterType,
    searchQuery,
    setSearchQuery,
    isLoading,
    bulkRemoveEntries,
  } = useEntries()

  const [createDialogOpen, setCreateDialogOpen] = React.useState(false)
  const [isBulkSelecting, setIsBulkSelecting] = React.useState(false)
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set())
  const [isBulkDeleting, setIsBulkDeleting] = React.useState(false)

  const toggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleSelectAll = () => {
    if (selectedIds.size === filteredEntries.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(filteredEntries.map((e) => e.id)))
    }
  }

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return
    setIsBulkDeleting(true)
    try {
      await bulkRemoveEntries(Array.from(selectedIds))
      toast.success(`Deleted ${selectedIds.size} entries`)
      setSelectedIds(new Set())
      setIsBulkSelecting(false)
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to delete entries"
      toast.error(msg)
    } finally {
      setIsBulkDeleting(false)
    }
  }

  return (
    <div className="flex h-full flex-col bg-[var(--paper)]">
      {/* Ledger Header & Actions */}
      <div className="space-y-3 border-b border-[var(--hair)] p-4">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h2 className="text-[12px] font-extrabold tracking-[.02em] uppercase">
              Vault Entries
            </h2>
            <p className="font-mono text-[9px] tracking-[.16em] uppercase text-[var(--ink-3)]">
              {String(filteredEntries.length).padStart(2, "0")} / 5000{" "}
              {filteredEntries.length === 1 ? "entry" : "entries"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="border border-[var(--hair)] px-2.5 py-1.5 font-mono text-[9.5px] tracking-[.14em] uppercase text-[var(--ink-2)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
              onClick={() => {
                setIsBulkSelecting((prev) => !prev)
                setSelectedIds(new Set())
              }}
            >
              {isBulkSelecting ? "Done" : "Select"}
            </button>
            <button
              type="button"
              className="border border-[var(--ink)] bg-[var(--ink)] px-3 py-1.5 font-mono text-[9.5px] tracking-[.14em] uppercase text-[var(--paper)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent)]"
              onClick={() => setCreateDialogOpen(true)}
            >
              New Entry
            </button>
          </div>
        </div>

        {/* Search Bar (underline style) */}
        <div className="relative flex items-center">
          <input
            placeholder="Search titles, usernames, notes..."
            value={searchQuery}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full border-0 border-b border-[var(--ink-3)] bg-transparent py-1.5 pr-6 font-mono text-[11px] tracking-[.04em] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-b-[var(--ink)] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-0 text-[var(--ink-3)] hover:text-[var(--ink)]"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {/* Filter Tabs */}
        <div className="grid grid-cols-4 border border-[var(--hair)]">
          {(
            [
              { id: "all", label: "All" },
              { id: "password", label: "Passwords" },
              { id: "secure_note", label: "Notes" },
              { id: "file", label: "Files" },
            ] as const
          ).map((tab) => {
            const active = filterType === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                className={`border-r border-[var(--hair)] py-1.5 text-center font-mono text-[9px] tracking-[.12em] uppercase transition-colors last:border-r-0 ${
                  active
                    ? "bg-[var(--ink)] text-[var(--paper)]"
                    : "text-[var(--ink-2)] hover:bg-[var(--surface)]"
                }`}
                onClick={() => setFilterType(tab.id as "all" | EntryType)}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* Bulk Action Bar */}
        {isBulkSelecting && (
          <div className="flex items-center justify-between border border-[var(--hair)] bg-[var(--surface)] p-2 font-mono text-[10px] tracking-[.08em] uppercase">
            <button
              type="button"
              onClick={handleSelectAll}
              className="flex items-center gap-1.5 hover:text-[var(--ink)]"
            >
              {selectedIds.size === filteredEntries.length &&
              filteredEntries.length > 0 ? (
                <CheckSquare className="size-3.5" />
              ) : (
                <Square className="size-3.5" />
              )}
              {selectedIds.size === filteredEntries.length
                ? "Deselect All"
                : "Select All"}
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 border border-[var(--accent)] bg-[var(--accent)] px-2.5 py-1 text-[9.5px] text-[var(--paper)] disabled:opacity-40"
              disabled={selectedIds.size === 0 || isBulkDeleting}
              onClick={handleBulkDelete}
            >
              {isBulkDeleting ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Trash2 className="size-3" />
              )}
              Delete ({selectedIds.size})
            </button>
          </div>
        )}
      </div>

      {/* Entry List Items */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex h-32 items-center justify-center gap-2 font-mono text-[10px] tracking-[.12em] uppercase text-[var(--ink-3)]">
            <Loader2 className="size-3.5 animate-spin" />
            Decrypting vault entries...
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="p-6 font-mono text-[10px] tracking-[.1em] uppercase text-[var(--ink-3)]">
            {searchQuery
              ? `No entries found matching "${searchQuery}"`
              : 'No entries in this view. Click "New Entry" to get started.'}
          </div>
        ) : (
          filteredEntries.map((entry, idx) => {
            const isSelected = selectedId === entry.id
            const isChecked = selectedIds.has(entry.id)
            const failed = isDecryptFailed(entry)
            const num = String(idx + 1).padStart(2, "0")

            let title = "Damaged Entry"
            let subtitle = ""
            const kindLabel =
              entry.type === "password"
                ? "Password"
                : entry.type === "file"
                  ? "File"
                  : "Note"

            if (!failed) {
              if (entry.type === "file") {
                title = entry.data.fileName
                subtitle = formatBytes(entry.data.fileSize)
              } else if (entry.type === "password") {
                title = entry.data.title
                subtitle = entry.data.username || entry.data.url || ""
              } else {
                title = entry.data.title
                subtitle = entry.data.text.slice(0, 40)
              }
            }

            return (
              <div
                key={entry.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedId(entry.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    setSelectedId(entry.id)
                  }
                }}
                className={`group grid w-full cursor-pointer grid-cols-[30px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-[var(--hair)] px-4 py-3 text-left transition-colors select-none ${
                  isSelected
                    ? "bg-[var(--ink)] text-[var(--paper)]"
                    : "hover:bg-[var(--surface)]"
                } ${failed ? "border-l-2 border-l-[var(--accent)]" : ""}`}
              >
                {isBulkSelecting ? (
                  <button
                    type="button"
                    onClick={(e) => toggleSelect(entry.id, e)}
                    className="shrink-0"
                  >
                    {isChecked ? (
                      <CheckSquare className="size-4" />
                    ) : (
                      <Square className="size-4" />
                    )}
                  </button>
                ) : (
                  <span
                    className={`font-mono text-[9.5px] ${
                      failed
                        ? "text-[var(--accent-text)]"
                        : "text-[var(--ink-3)]"
                    }`}
                  >
                    {num}
                  </span>
                )}

                <div className="min-w-0">
                  <b
                    className={`block truncate text-[13px] font-bold tracking-[-0.012em] ${
                      failed ? "text-[var(--accent-text)]" : ""
                    }`}
                  >
                    {failed ? "Could Not Decrypt" : title}
                  </b>
                  {subtitle && (
                    <span className="mt-0.5 block truncate font-mono text-[9.5px] tracking-[.05em] text-[var(--ink-3)]">
                      {subtitle}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {!failed &&
                    entry.type === "password" &&
                    entry.data.password && (
                      <button
                        type="button"
                        className="p-1 opacity-0 transition-opacity group-hover:opacity-100"
                        onClick={(e) => {
                          e.stopPropagation()
                          copyToClipboard(entry.data.password!, {
                            label: "Password",
                          })
                        }}
                        title="Quick copy password"
                      >
                        <Copy className="size-3.5" />
                      </button>
                    )}
                  <span
                    className={`font-mono text-[8.5px] tracking-[.14em] uppercase ${
                      entry.type === "file"
                        ? "text-[var(--accent-text)]"
                        : "text-[var(--ink-3)]"
                    }`}
                  >
                    {kindLabel}
                  </span>
                </div>
              </div>
            )
          })
        )}
      </div>

      <EntryDialog open={createDialogOpen} onOpenChange={setCreateDialogOpen} />
    </div>
  )
}

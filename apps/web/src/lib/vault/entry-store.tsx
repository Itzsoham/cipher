"use client"

import * as React from "react"
import {
  bulkDeleteVaultEntries,
  createVaultEntry,
  deleteVaultEntry,
  fetchAndDecryptEntries,
  updateVaultEntry,
} from "./entry-client"
import {
  type DecryptedVaultEntry,
  type EntryType,
  isDecryptFailed,
  type PasswordEntryPayload,
  type SecureNoteEntryPayload,
} from "./entry-types"

export interface TitleCategory {
  title: string
  count: number
  url?: string
}

interface EntryContextValue {
  entries: DecryptedVaultEntry[]
  filteredEntries: DecryptedVaultEntry[]
  titleCategories: TitleCategory[]
  passwordCategories: TitleCategory[]
  selectedId: string | null
  selectedEntry: DecryptedVaultEntry | null
  vk: CryptoKey | null
  userId: string | null
  filterType: "all" | EntryType
  filterTitle: string | null
  searchQuery: string
  isLoading: boolean
  error: string | null
  setSelectedId: (id: string | null) => void
  setFilterType: (type: "all" | EntryType) => void
  setFilterTitle: (title: string | null) => void
  setSearchQuery: (query: string) => void
  refreshEntries: () => Promise<void>
  addEntry: (
    type: "password" | "secure_note",
    data: PasswordEntryPayload | SecureNoteEntryPayload
  ) => Promise<DecryptedVaultEntry>
  addFileEntry: (entry: DecryptedVaultEntry) => void
  editEntry: (
    id: string,
    type: EntryType,
    data: PasswordEntryPayload | SecureNoteEntryPayload
  ) => Promise<void>
  removeEntry: (id: string) => Promise<void>
  bulkRemoveEntries: (ids: string[]) => Promise<void>
  clearEntries: () => void
}

const EntryContext = React.createContext<EntryContextValue | null>(null)

interface EntryProviderProps {
  vk: CryptoKey | null
  userId: string | null
  children: React.ReactNode
}

export function EntryProvider({ vk, userId, children }: EntryProviderProps) {
  const [entries, setEntries] = React.useState<DecryptedVaultEntry[]>([])
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [filterType, setFilterTypeState] = React.useState<"all" | EntryType>("password")
  const [filterTitle, setFilterTitle] = React.useState<string | null>(null)
  const [searchQuery, setSearchQuery] = React.useState<string>("")

  const setFilterType = React.useCallback((next: "all" | EntryType) => {
    setFilterTypeState(next)
    setFilterTitle(null)
  }, [])
  const [isLoading, setIsLoading] = React.useState<boolean>(
    Boolean(vk && userId)
  )
  const [error, setError] = React.useState<string | null>(null)

  const clearEntries = React.useCallback(() => {
    setEntries([])
    setSelectedId(null)
    setFilterTitle(null)
    setSearchQuery("")
    setError(null)
  }, [])

  const refreshEntries = React.useCallback(async () => {
    if (!vk || !userId) {
      clearEntries()
      return
    }

    setIsLoading(true)
    setError(null)
    try {
      const decrypted = await fetchAndDecryptEntries(vk, userId)
      setEntries(decrypted)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load entries"
      setError(msg)
    } finally {
      setIsLoading(false)
    }
  }, [vk, userId, clearEntries])

  // Automatically fetch when VK and userId are present
  React.useEffect(() => {
    let active = true
    if (vk && userId) {
      fetchAndDecryptEntries(vk, userId)
        .then((decrypted) => {
          if (active) {
            setEntries(decrypted)
            setIsLoading(false)
          }
        })
        .catch((err: unknown) => {
          if (active) {
            setError(err instanceof Error ? err.message : "Failed to load entries")
            setIsLoading(false)
          }
        })
    }
    return () => {
      active = false
    }
  }, [vk, userId])

  const addFileEntry = React.useCallback((entry: DecryptedVaultEntry) => {
    setEntries((prev) => [entry, ...prev])
    setFilterTypeState((prev) =>
      prev === "all" || prev === entry.type ? prev : entry.type
    )
    setSelectedId(entry.id)
  }, [])

  const addEntry = React.useCallback(
    async (
      type: "password" | "secure_note",
      data: PasswordEntryPayload | SecureNoteEntryPayload
    ): Promise<DecryptedVaultEntry> => {
      if (!vk || !userId) throw new Error("Vault is locked")

      const newEntry = await createVaultEntry({
        type,
        data,
        vk,
        userId,
      })

      setEntries((prev) => [newEntry, ...prev])
      setFilterTypeState((prev) =>
        prev === "all" || prev === type ? prev : type
      )
      setSelectedId(newEntry.id)
      return newEntry
    },
    [vk, userId]
  )

  const editEntry = React.useCallback(
    async (
      id: string,
      type: EntryType,
      data: PasswordEntryPayload | SecureNoteEntryPayload
    ): Promise<void> => {
      if (!vk || !userId) throw new Error("Vault is locked")

      const current = entries.find((e) => e.id === id)
      if (!current) throw new Error("Entry not found in store")

      const result = await updateVaultEntry({
        id,
        type,
        data,
        entryVersion: current.entryVersion,
        vk,
        userId,
      })

      setEntries((prev) =>
        prev.map((e) => {
          if (e.id !== id) return e
          if (type === "password") {
            return {
              ...e,
              type: "password",
              entryVersion: result.entryVersion,
              updatedAt: result.updatedAt,
              data: data as PasswordEntryPayload,
            }
          } else {
            return {
              ...e,
              type: "secure_note",
              entryVersion: result.entryVersion,
              updatedAt: result.updatedAt,
              data: data as SecureNoteEntryPayload,
            }
          }
        })
      )
    },
    [vk, userId, entries]
  )

  const removeEntry = React.useCallback(
    async (id: string): Promise<void> => {
      const current = entries.find((e) => e.id === id)
      if (!current) return

      await deleteVaultEntry(id, current.entryVersion)

      setEntries((prev) => prev.filter((e) => e.id !== id))
      if (selectedId === id) {
        setSelectedId(null)
      }
    },
    [entries, selectedId]
  )

  const bulkRemoveEntries = React.useCallback(
    async (ids: string[]): Promise<void> => {
      const targets = entries
        .filter((e) => ids.includes(e.id))
        .map((e) => ({ id: e.id, entryVersion: e.entryVersion }))

      if (targets.length === 0) return

      await bulkDeleteVaultEntries(targets)

      setEntries((prev) => prev.filter((e) => !ids.includes(e.id)))
      if (selectedId && ids.includes(selectedId)) {
        setSelectedId(null)
      }
    },
    [entries, selectedId]
  )

  const passwordCategories = React.useMemo<TitleCategory[]>(() => {
    const map = new Map<string, TitleCategory>()
    for (const entry of entries) {
      if (isDecryptFailed(entry) || entry.type !== "password") continue
      const rawTitle = entry.data.title?.trim()
      if (!rawTitle) continue
      const key = rawTitle.toLowerCase()
      const existing = map.get(key)
      const entryUrl = entry.data.url?.trim() || undefined
      if (existing) {
        existing.count += 1
        if (!existing.url && entryUrl) {
          existing.url = entryUrl
        }
      } else {
        map.set(key, {
          title: rawTitle,
          count: 1,
          url: entryUrl,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
    )
  }, [entries])

  const titleCategories = React.useMemo<TitleCategory[]>(() => {
    const map = new Map<string, TitleCategory>()
    for (const entry of entries) {
      if (isDecryptFailed(entry) || entry.type === "file") continue
      if (filterType !== "all" && entry.type !== filterType) continue

      const label =
        entry.type === "password"
          ? entry.data.title?.trim()
          : entry.data.category?.trim()
      if (!label) continue

      const key = label.toLowerCase()
      const existing = map.get(key)
      const entryUrl =
        entry.type === "password" && entry.data.url?.trim()
          ? entry.data.url.trim()
          : undefined
      if (existing) {
        existing.count += 1
        if (!existing.url && entryUrl) {
          existing.url = entryUrl
        }
      } else {
        map.set(key, {
          title: label,
          count: 1,
          url: entryUrl,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
    )
  }, [entries, filterType])

  // Filtered & searched entries computation
  const filteredEntries = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const targetTitle = filterTitle?.trim().toLowerCase() ?? null

    return entries.filter((entry) => {
      // 1. Filter by tab type
      if (filterType !== "all" && entry.type !== filterType) {
        return false
      }

      // 2. Filter by category (password title or secure_note category)
      if (targetTitle) {
        if (isDecryptFailed(entry) || entry.type === "file") return false
        const entryCat =
          entry.type === "password"
            ? entry.data.title.trim().toLowerCase()
            : (entry.data.category?.trim() || "").toLowerCase()
        if (entryCat !== targetTitle) return false
      }

      // 3. If no search query, include all
      if (!q) return true

      // Failed entries only match on their type or error indicator
      if (isDecryptFailed(entry)) {
        return "could not decrypt".includes(q) || entry.type.includes(q)
      }

      // Password entries: search in title, username, url, notes. Never search custom hidden fields.
      if (entry.type === "password") {
        const d = entry.data
        if (d.title.toLowerCase().includes(q)) return true
        if (d.username && d.username.toLowerCase().includes(q)) return true
        if (d.url && d.url.toLowerCase().includes(q)) return true
        if (d.notes && d.notes.toLowerCase().includes(q)) return true
        // Plaintext custom fields only
        if (
          d.customFields?.some(
            (f) =>
              f.type === "text" &&
              (f.name.toLowerCase().includes(q) || f.value.toLowerCase().includes(q))
          )
        ) {
          return true
        }
        return false
      }

      // Secure Note entries: search in title, category, text. Never search custom hidden fields.
      if (entry.type === "secure_note") {
        const d = entry.data
        if (d.title.toLowerCase().includes(q)) return true
        if (d.category && d.category.toLowerCase().includes(q)) return true
        if (d.text && d.text.toLowerCase().includes(q)) return true
        if (
          d.customFields?.some(
            (f) =>
              f.type === "text" &&
              (f.name.toLowerCase().includes(q) || f.value.toLowerCase().includes(q))
          )
        ) {
          return true
        }
        return false
      }

      // File entries: search in fileName and notes
      if (entry.type === "file") {
        const d = entry.data
        if (d.fileName.toLowerCase().includes(q)) return true
        if (d.notes && d.notes.toLowerCase().includes(q)) return true
        if (
          d.customFields?.some(
            (f) =>
              f.type === "text" &&
              (f.name.toLowerCase().includes(q) || f.value.toLowerCase().includes(q))
          )
        ) {
          return true
        }
        return false
      }

      return false
    })
  }, [entries, filterType, filterTitle, searchQuery])

  const selectedEntry = React.useMemo(() => {
    if (!selectedId) return null
    return entries.find((e) => e.id === selectedId) ?? null
  }, [entries, selectedId])

  const value: EntryContextValue = {
    entries,
    filteredEntries,
    titleCategories,
    passwordCategories,
    selectedId,
    selectedEntry,
    vk,
    userId,
    filterType,
    filterTitle,
    searchQuery,
    isLoading,
    error,
    setSelectedId,
    setFilterType,
    setFilterTitle,
    setSearchQuery,
    refreshEntries,
    addEntry,
    addFileEntry,
    editEntry,
    removeEntry,
    bulkRemoveEntries,
    clearEntries,
  }

  return <EntryContext.Provider value={value}>{children}</EntryContext.Provider>
}

export function useEntries(): EntryContextValue {
  const ctx = React.useContext(EntryContext)
  if (!ctx) {
    throw new Error("useEntries must be used within an EntryProvider")
  }
  return ctx
}


"use client"

import * as React from "react"
import { copyToClipboard } from "@/lib/vault/clipboard"
import { useEntries } from "@/lib/vault/entry-store"
import {
  type DecryptedVaultEntry,
  isDecryptFailed,
  sanitizeWebUrl,
} from "@/lib/vault/entry-types"
import {
  downloadVaultFile,
  previewVaultFile,
  formatBytes,
  PREVIEW_ALLOWLIST,
} from "@/lib/vault/file-client"
import { Button } from "@cipher/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@cipher/ui/components/dialog"
import {
  AlertTriangle,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"
import { EntryDialog } from "./entry-dialog"

interface EntryDetailProps {
  entry: DecryptedVaultEntry | null
}

export function EntryDetail({ entry }: EntryDetailProps) {
  const { removeEntry, vk, userId } = useEntries()

  const [passwordRevealed, setPasswordRevealed] = React.useState(false)
  const [noteRevealed, setNoteRevealed] = React.useState(false)
  const [revealedCustomFields, setRevealedCustomFields] = React.useState<
    Record<number, boolean>
  >({})
  const [editOpen, setEditOpen] = React.useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)

  // File download and preview states
  const [isDownloading, setIsDownloading] = React.useState(false)
  const [previewOpen, setPreviewOpen] = React.useState(false)
  const [previewLoading, setPreviewLoading] = React.useState(false)
  const [previewData, setPreviewData] = React.useState<{
    type: "img" | "text"
    content: string
    revoke?: () => void
  } | null>(null)

  // Auto-re-hide revealed password or note after 10 seconds
  React.useEffect(() => {
    if (!passwordRevealed) return
    const timer = setTimeout(() => {
      setPasswordRevealed(false)
    }, 10_000)

    return () => clearTimeout(timer)
  }, [passwordRevealed])

  React.useEffect(() => {
    if (!noteRevealed) return
    const timer = setTimeout(() => {
      setNoteRevealed(false)
    }, 10_000)

    return () => clearTimeout(timer)
  }, [noteRevealed])

  // Lock and unmount cleanup: revoke preview object URLs
  React.useEffect(() => {
    return () => {
      if (previewData?.revoke) {
        previewData.revoke()
      }
    }
  }, [previewData])

  if (!entry) {
    return (
      <div className="flex h-full flex-col justify-center p-8">
        <div className="cl-stamp">No record selected</div>
        <h3 className="mt-1.5 text-[24px] font-extrabold tracking-[-0.035em] uppercase">
          Nothing selected
        </h3>
        <p className="mt-2 max-w-[44ch] text-[13px] leading-relaxed text-[var(--ink-2)]">
          Select an entry from the ledger to view its decrypted details.
        </p>
      </div>
    )
  }

  const handleDelete = async () => {
    setIsDeleting(true)
    try {
      await removeEntry(entry.id)
      toast.success("Entry deleted")
      setDeleteConfirmOpen(false)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to delete entry")
    } finally {
      setIsDeleting(false)
    }
  }

  const handleDownloadFile = async () => {
    if (isDecryptFailed(entry) || entry.type !== "file" || !vk || !userId) return
    setIsDownloading(true)
    try {
      await downloadVaultFile(entry, vk, userId)
      toast.success("File decrypted and downloaded")
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to download file")
    } finally {
      setIsDownloading(false)
    }
  }

  const handlePreviewFile = async () => {
    if (isDecryptFailed(entry) || entry.type !== "file" || !vk || !userId) return
    setPreviewLoading(true)
    try {
      const data = await previewVaultFile(entry, vk, userId)
      setPreviewData(data)
      setPreviewOpen(true)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Preview failed")
    } finally {
      setPreviewLoading(false)
    }
  }

  // Handle Decryption Failure Row / View
  if (isDecryptFailed(entry)) {
    return (
      <div className="max-w-2xl space-y-6 p-7">
        <div className="border border-[var(--accent)] bg-[var(--surface)] p-6">
          <div className="flex items-start gap-4">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-[var(--accent-text)]" />
            <div className="space-y-2">
              <div className="cl-stamp" style={{ color: "var(--accent-text)" }}>
                Integrity verification failed
              </div>
              <h3 className="text-[20px] font-extrabold tracking-[-0.03em] uppercase text-[var(--accent-text)]">
                Could Not Decrypt Entry
              </h3>
              <p className="text-[12.5px] leading-relaxed text-[var(--ink-2)]">
                This record failed authentication tag or AAD verification. This
                may indicate data corruption, tampering, or a key mismatch. The
                original ciphertext has not been modified or removed.
              </p>
              <div className="space-y-1 pt-2 font-mono text-[10.5px] text-[var(--ink-3)]">
                <p>Entry ID: {entry.id}</p>
                <p>Type: {entry.type}</p>
                <p>Version: {entry.entryVersion}</p>
              </div>
            </div>
          </div>

          <div className="mt-6 flex justify-end border-t border-[var(--hair)] pt-4">
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setDeleteConfirmOpen(true)}
              className="gap-1.5 font-mono text-[10px] tracking-[.14em] uppercase"
            >
              <Trash2 className="size-3.5" />
              Delete Damaged Entry
            </Button>
          </div>
        </div>

        <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete Damaged Entry</DialogTitle>
              <DialogDescription>
                This will permanently delete this ciphertext record from the
                server. This action cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setDeleteConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={handleDelete}
                disabled={isDeleting}
              >
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  const isPassword = entry.type === "password"
  const isFile = entry.type === "file"
  const safeUrl = isPassword ? sanitizeWebUrl(entry.data.url) : null
  const canPreview =
    isFile && Boolean(PREVIEW_ALLOWLIST[entry.data.mimeType])

  return (
    <div className="max-w-2xl space-y-6 p-7">
      {/* Header bar */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="cl-stamp">
            {isPassword
              ? "Password"
              : isFile
                ? `File · ${formatBytes(entry.data.fileSize)}`
                : entry.data.category?.trim()
                  ? `Secure Note · ${entry.data.category.trim()}`
                  : "Secure Note"}{" "}
            · Updated {new Date(entry.updatedAt).toLocaleDateString()}
          </div>
          <h2 className="mt-1 text-[26px] font-extrabold leading-[0.95] tracking-[-0.035em] uppercase">
            {isFile ? entry.data.fileName : entry.data.title}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {!isFile && (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="inline-flex items-center gap-1.5 border border-[var(--ink)] px-3 py-1.5 font-mono text-[9.5px] tracking-[.14em] uppercase transition-colors hover:bg-[var(--ink)] hover:text-[var(--paper)]"
            >
              <Edit3 className="size-3" />
              Edit
            </button>
          )}
          <button
            type="button"
            onClick={() => setDeleteConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 border border-[var(--hair)] px-3 py-1.5 font-mono text-[9.5px] tracking-[.14em] uppercase text-[var(--ink-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-text)]"
          >
            <Trash2 className="size-3" />
            Delete
          </button>
        </div>
      </div>

      {/* Entry Details */}
      {isFile ? (
        <div className="space-y-4">
          <dl className="border-t-2 border-[var(--line)]">
            <div className="grid grid-cols-[132px_minmax(0,1fr)] border-b border-[var(--hair)]">
              <dt className="py-3 font-mono text-[9.5px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                Filename
              </dt>
              <dd className="py-3 font-mono text-[12.5px] break-all select-all">
                {entry.data.fileName}
              </dd>
            </div>
            <div className="grid grid-cols-[132px_minmax(0,1fr)] border-b border-[var(--hair)]">
              <dt className="py-3 font-mono text-[9.5px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                Format
              </dt>
              <dd className="py-3 font-mono text-[12.5px] text-[var(--ink-2)]">
                {entry.data.mimeType}
              </dd>
            </div>
            <div className="grid grid-cols-[132px_minmax(0,1fr)] border-b border-[var(--hair)]">
              <dt className="py-3 font-mono text-[9.5px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                Size
              </dt>
              <dd className="py-3 font-mono text-[12.5px]">
                {formatBytes(entry.data.fileSize)}
              </dd>
            </div>
          </dl>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadFile}
              disabled={isDownloading}
              className="inline-flex items-center gap-2 bg-[var(--ink)] px-4 py-2.5 font-mono text-[10px] tracking-[.16em] uppercase text-[var(--paper)] transition-colors hover:bg-[var(--accent)] disabled:opacity-50"
            >
              {isDownloading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Download className="size-3.5" />
              )}
              Download File
            </button>

            {canPreview && (
              <button
                type="button"
                onClick={handlePreviewFile}
                disabled={previewLoading}
                className="inline-flex items-center gap-2 border border-[var(--ink)] px-4 py-2.5 font-mono text-[10px] tracking-[.16em] uppercase transition-colors hover:bg-[var(--ink)] hover:text-[var(--paper)] disabled:opacity-50"
              >
                {previewLoading ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Eye className="size-3.5" />
                )}
                Preview
              </button>
            )}
          </div>

          {entry.data.notes && (
            <p className="mt-5 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-[var(--ink-2)] select-all">
              {entry.data.notes}
            </p>
          )}
        </div>
      ) : isPassword ? (
        <div className="space-y-4">
          <dl className="border-t-2 border-[var(--line)]">
            {entry.data.username && (
              <div className="grid grid-cols-[132px_minmax(0,1fr)] border-b border-[var(--hair)]">
                <dt className="py-3 font-mono text-[9.5px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                  Account
                </dt>
                <dd className="flex items-center justify-between gap-2 py-3 font-mono text-[12.5px] break-all">
                  <span className="select-all">{entry.data.username}</span>
                  <button
                    type="button"
                    className="border border-[var(--hair)] px-2 py-0.5 font-mono text-[8.5px] tracking-[.14em] uppercase transition-colors hover:border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)]"
                    onClick={() =>
                      copyToClipboard(entry.data.username!, {
                        label: "Username",
                      })
                    }
                    title="Copy username"
                  >
                    Copy
                  </button>
                </dd>
              </div>
            )}

            {entry.data.password && (
              <div className="grid grid-cols-[132px_minmax(0,1fr)] border-b border-[var(--hair)]">
                <dt className="py-3 font-mono text-[9.5px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                  Password
                  {passwordRevealed && (
                    <span className="mt-1 block text-[8.5px] text-[var(--accent-text)]">
                      Auto-hiding in 10s
                    </span>
                  )}
                </dt>
                <dd className="flex items-center justify-between gap-2 py-3 font-mono text-[12.5px] break-all">
                  <span className="select-all">
                    {passwordRevealed
                      ? entry.data.password
                      : "••••••••••••••••"}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      className="border border-[var(--hair)] p-1 text-[var(--ink-2)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
                      onClick={() => setPasswordRevealed((prev) => !prev)}
                      title={
                        passwordRevealed
                          ? "Hide password"
                          : "Show password (auto-hides after 10s)"
                      }
                    >
                      {passwordRevealed ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <Eye className="size-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      className="border border-[var(--ink)] px-2 py-0.5 font-mono text-[8.5px] tracking-[.14em] uppercase transition-colors hover:bg-[var(--ink)] hover:text-[var(--paper)]"
                      onClick={() =>
                        copyToClipboard(entry.data.password!, {
                          label: "Password",
                        })
                      }
                      title="Copy password"
                    >
                      Copy
                    </button>
                  </div>
                </dd>
              </div>
            )}

            {entry.data.url && (
              <div className="grid grid-cols-[132px_minmax(0,1fr)] border-b border-[var(--hair)]">
                <dt className="py-3 font-mono text-[9.5px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                  URL
                </dt>
                <dd className="flex items-center justify-between gap-2 py-3 font-mono text-[12.5px] break-all">
                  {safeUrl ? (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex max-w-md items-center gap-1 truncate border-b border-[var(--hair)] hover:border-[var(--ink)]"
                    >
                      {safeUrl}
                      <ExternalLink className="size-3 shrink-0" />
                    </a>
                  ) : (
                    <span className="truncate text-[var(--ink-3)] italic">
                      {entry.data.url} (untrusted scheme)
                    </span>
                  )}
                  {safeUrl && (
                    <button
                      type="button"
                      className="border border-[var(--hair)] px-2 py-0.5 font-mono text-[8.5px] tracking-[.14em] uppercase transition-colors hover:border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)]"
                      onClick={() => copyToClipboard(safeUrl, { label: "URL" })}
                      title="Copy URL"
                    >
                      Copy
                    </button>
                  )}
                </dd>
              </div>
            )}
          </dl>

          {entry.data.notes && (
            <p className="mt-5 text-[13px] leading-relaxed whitespace-pre-wrap text-[var(--ink-2)] select-all">
              {entry.data.notes}
            </p>
          )}
        </div>
      ) : (
        /* Secure Note View */
        <div className="space-y-4 border-t-2 border-[var(--line)] pt-4">
          <div className="flex items-center justify-between font-mono text-[9.5px] tracking-[.16em] uppercase text-[var(--ink-3)]">
            <div className="flex items-center gap-2.5">
              <span>Secure Content</span>
              {noteRevealed && (
                <span className="text-[8.5px] text-[var(--accent-text)]">
                  Auto-hiding in 10s
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="border border-[var(--hair)] p-1 text-[var(--ink-2)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
                onClick={() => setNoteRevealed((prev) => !prev)}
                title={
                  noteRevealed
                    ? "Hide note"
                    : "Show note (auto-hides after 10s)"
                }
              >
                {noteRevealed ? (
                  <EyeOff className="size-3.5" />
                ) : (
                  <Eye className="size-3.5" />
                )}
              </button>
              <button
                type="button"
                className="border border-[var(--ink)] px-2 py-0.5 text-[8.5px] text-[var(--ink)] transition-colors hover:bg-[var(--ink)] hover:text-[var(--paper)]"
                onClick={() =>
                  copyToClipboard(entry.data.text, { label: "Note Content" })
                }
                title="Copy note"
              >
                Copy
              </button>
            </div>
          </div>
          <pre className="border border-[var(--hair)] bg-[var(--well)] p-4 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap select-all">
            {noteRevealed ? entry.data.text : "••••••••••••••••"}
          </pre>
        </div>
      )}

      {/* Custom Fields */}
      {!isFile &&
        entry.data.customFields &&
        entry.data.customFields.length > 0 && (
          <div className="space-y-2 border-t border-[var(--hair)] pt-4">
            <h4 className="font-mono text-[9.5px] tracking-[.16em] uppercase text-[var(--ink-3)]">
              Custom Fields
            </h4>
            <dl className="border-t border-[var(--hair)]">
              {entry.data.customFields.map((field, idx) => {
                const isHidden = field.type === "hidden"
                const isRevealed = Boolean(revealedCustomFields[idx])

                return (
                  <div
                    key={idx}
                    className="grid grid-cols-[132px_minmax(0,1fr)] border-b border-[var(--hair)]"
                  >
                    <dt className="py-2.5 font-mono text-[9.5px] tracking-[.14em] uppercase text-[var(--ink-3)]">
                      {field.name}
                    </dt>
                    <dd className="flex items-center justify-between gap-2 py-2.5 font-mono text-[12.5px]">
                      <span className="select-all">
                        {isHidden && !isRevealed ? "••••••••" : field.value}
                      </span>
                      <div className="flex items-center gap-1">
                        {isHidden && (
                          <button
                            type="button"
                            className="border border-[var(--hair)] p-1 text-[var(--ink-2)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
                            onClick={() =>
                              setRevealedCustomFields((prev) => ({
                                ...prev,
                                [idx]: !prev[idx],
                              }))
                            }
                          >
                            {isRevealed ? (
                              <EyeOff className="size-3.5" />
                            ) : (
                              <Eye className="size-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          className="border border-[var(--hair)] px-2 py-0.5 font-mono text-[8.5px] tracking-[.14em] uppercase hover:border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)]"
                          onClick={() =>
                            copyToClipboard(field.value, { label: field.name })
                          }
                        >
                          Copy
                        </button>
                      </div>
                    </dd>
                  </div>
                )
              })}
            </dl>
          </div>
        )}

      <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-[var(--hair)] pt-3 font-mono text-[9px] tracking-[.1em] uppercase text-[var(--ink-3)]">
        <span>Vault key v1</span>
        <span>AES-256-GCM</span>
        <span>Padded 512b</span>
        <span>Bound to user + entry id</span>
      </div>

      {/* Edit Dialog */}
      <EntryDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        entryToEdit={entry}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Entry</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete &quot;
              {isFile ? entry.data.fileName : entry.data.title}&quot;? This
              cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={isDeleting}
            >
              Delete Entry
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Safe Allowlisted Preview Dialog */}
      <Dialog
        open={previewOpen}
        onOpenChange={(open) => {
          setPreviewOpen(open)
          if (!open && previewData?.revoke) {
            previewData.revoke()
            setPreviewData(null)
          }
        }}
      >
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Preview: {isFile ? entry.data.fileName : "Document"}
            </DialogTitle>
            <DialogDescription>
              Decrypted client-side from zero-knowledge object storage.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 flex justify-center items-center">
            {previewData?.type === "img" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewData.content}
                alt={isFile ? entry.data.fileName : "Preview"}
                className="max-h-[60vh] max-w-full rounded-md object-contain"
              />
            ) : previewData?.type === "text" ? (
              <pre className="max-h-[60vh] w-full overflow-auto rounded-md bg-muted p-4 font-mono text-xs whitespace-pre-wrap select-all">
                {previewData.content}
              </pre>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setPreviewOpen(false)
                if (previewData?.revoke) {
                  previewData.revoke()
                  setPreviewData(null)
                }
              }}
            >
              Close
            </Button>
            <Button onClick={handleDownloadFile} className="gap-2">
              <Download className="size-4" /> Download
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@cipher/ui/components/button"
import { Input } from "@cipher/ui/components/input"
import { Label } from "@cipher/ui/components/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@cipher/ui/components/dialog"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@cipher/ui/components/alert"
import { useVault } from "@/hooks/use-vault"
import { verifyBackup, executeRestore } from "@/lib/vault/import"
import { formatBytes } from "@/lib/vault/file-client"
import type { BackupAuditReport } from "@/lib/vault/backup-types"
import {
  CheckCircle2,
  FileArchive,
  HardDriveUpload,
  Loader2,
  ShieldCheck,
  Upload,
} from "lucide-react"

export function ImportModal() {
  const router = useRouter()
  const { sessionVK, config } = useVault()

  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null)
  const [exportPassphrase, setExportPassphrase] = useState("")

  const [isVerifying, setIsVerifying] = useState(false)
  const [isRestoring, setIsRestoring] = useState(false)
  const [progressStatus, setProgressStatus] = useState("")
  const [progressPercent, setProgressPercent] = useState(0)

  const [auditReport, setAuditReport] = useState<BackupAuditReport | null>(null)
  const [restoreSuccess, setRestoreSuccess] = useState(false)

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0]
    if (!selected) return

    setFile(selected)
    setAuditReport(null)
    setRestoreSuccess(false)

    try {
      const buffer = await selected.arrayBuffer()
      setFileBytes(new Uint8Array(buffer))
    } catch {
      toast.error("Failed to read selected backup file.")
    }
  }

  async function handleVerify(e?: React.FormEvent) {
    if (e) e.preventDefault()
    if (!fileBytes || !exportPassphrase || isVerifying || isRestoring) return

    setIsVerifying(true)
    setProgressStatus("Verifying backup archive...")
    setProgressPercent(0)
    setAuditReport(null)

    try {
      const report = await verifyBackup(
        fileBytes,
        exportPassphrase,
        (status, pct) => {
          setProgressStatus(status)
          setProgressPercent(pct)
        }
      )
      setAuditReport(report)
      toast.success(
        `Backup verified: ${report.entryCount} entries, ${report.fileCount} attachments valid.`
      )
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Backup verification failed"
      toast.error(msg)
      setAuditReport(null)
    } finally {
      setIsVerifying(false)
      setProgressStatus("")
      setProgressPercent(0)
    }
  }

  async function handleRestore() {
    if (
      !auditReport ||
      !fileBytes ||
      !exportPassphrase ||
      !sessionVK ||
      !config?.userId ||
      isRestoring
    ) {
      return
    }

    setIsRestoring(true)
    setProgressStatus("Beginning vault restoration...")
    setProgressPercent(0)

    try {
      const result = await executeRestore(
        auditReport.manifest,
        fileBytes,
        exportPassphrase,
        sessionVK,
        config.userId,
        (status, pct) => {
          setProgressStatus(status)
          setProgressPercent(pct)
        }
      )

      setRestoreSuccess(true)
      toast.success(`Restoration complete! ${result.count} entries restored.`)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Restoration failed"
      toast.error(msg)
    } finally {
      setIsRestoring(false)
      setProgressStatus("")
      setProgressPercent(0)
    }
  }

  const isBusy = isVerifying || isRestoring

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2">
          <Upload className="h-4 w-4" />
          Import Backup
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HardDriveUpload className="h-5 w-5 text-primary" />
            Import Backup & Disaster Recovery
          </DialogTitle>
          <DialogDescription>
            Restore your entire vault from an encrypted{" "}
            <code className="rounded bg-muted px-1 py-0.5 text-xs">
              .cipher
            </code>{" "}
            backup archive.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          {/* File selector */}
          <div className="space-y-1.5">
            <Label htmlFor="backup-file">Select Backup File</Label>
            <Input
              id="backup-file"
              type="file"
              accept=".cipher,.zip"
              onChange={handleFileChange}
              disabled={isBusy}
            />
            {file && (
              <p className="flex items-center gap-1.5 pt-0.5 text-xs text-muted-foreground">
                <FileArchive className="h-3.5 w-3.5" />
                {file.name} ({formatBytes(file.size)})
              </p>
            )}
          </div>

          {/* Passphrase prompt */}
          <div className="space-y-1.5">
            <Label htmlFor="import-passphrase">Backup Export Passphrase</Label>
            <Input
              id="import-passphrase"
              type="password"
              placeholder="Passphrase used when creating the backup"
              value={exportPassphrase}
              onChange={(e) => {
                setExportPassphrase(e.target.value)
                setAuditReport(null)
              }}
              disabled={isBusy}
            />
          </div>

          {/* Verification / Progress Indicator */}
          {isBusy && (
            <div className="space-y-1.5 py-2">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{progressStatus}</span>
                <span>{progressPercent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Audit Report Breakdown */}
          {auditReport && !restoreSuccess && (
            <div className="space-y-3 rounded-lg border bg-card p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="h-5 w-5" />
                <span>Backup Verified (Phase 1 Passed)</span>
              </div>
              <p className="text-xs text-muted-foreground">
                All cryptographic signatures, schemas, and file tags matched.
                Zero database or storage changes have been made yet.
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                <div className="rounded bg-muted/50 p-2">
                  <span className="block text-muted-foreground">
                    Total Entries:
                  </span>
                  <span className="text-sm font-semibold">
                    {auditReport.entryCount}
                  </span>
                </div>
                <div className="rounded bg-muted/50 p-2">
                  <span className="block text-muted-foreground">
                    File Attachments:
                  </span>
                  <span className="text-sm font-semibold">
                    {auditReport.fileCount} (
                    {formatBytes(auditReport.totalFileBytes)})
                  </span>
                </div>
                <div className="col-span-2 rounded bg-muted/50 p-2">
                  <span className="block text-muted-foreground">
                    KDF Protection:
                  </span>
                  <span className="text-xs font-medium">
                    Argon2id (
                    {(auditReport.header.kdf.memoryKiB / 1024).toFixed(0)} MiB
                    RAM, {auditReport.header.kdf.iterations} passes)
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Success state */}
          {restoreSuccess && (
            <Alert className="border-emerald-500/50 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <AlertTitle className="text-sm font-semibold">
                Restoration Successful
              </AlertTitle>
              <AlertDescription className="text-xs">
                All entries and attachments have been re-encrypted under your
                vault key and committed to your account.
              </AlertDescription>
            </Alert>
          )}

          <DialogFooter className="flex flex-col gap-2 pt-2 sm:flex-row">
            {restoreSuccess ? (
              <Button
                className="w-full sm:w-auto"
                onClick={() => {
                  setOpen(false)
                  router.push("/vault")
                }}
              >
                Go to Vault
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleVerify}
                  disabled={!fileBytes || !exportPassphrase || isBusy}
                >
                  {isVerifying ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    "Verify Backup Only"
                  )}
                </Button>
                <Button
                  type="button"
                  onClick={auditReport ? handleRestore : handleVerify}
                  disabled={!fileBytes || !exportPassphrase || isBusy}
                >
                  {isRestoring ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Restoring...
                    </>
                  ) : auditReport ? (
                    "Confirm & Restore Vault"
                  ) : (
                    "Verify & Restore"
                  )}
                </Button>
              </>
            )}
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}

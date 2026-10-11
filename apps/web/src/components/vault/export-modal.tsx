"use client"

import { useState } from "react"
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
import { evaluatePasswordStrength } from "@/lib/vault/password-strength"
import { exportVault } from "@/lib/vault/export"
import { Download, HardDriveDownload, Loader2, ShieldAlert } from "lucide-react"

export function ExportModal() {
  const [open, setOpen] = useState(false)
  const [masterPassword, setMasterPassword] = useState("")
  const [exportPassphrase, setExportPassphrase] = useState("")
  const [confirmPassphrase, setConfirmPassphrase] = useState("")
  const [isExporting, setIsExporting] = useState(false)
  const [progressStatus, setProgressStatus] = useState("")
  const [progressPercent, setProgressPercent] = useState(0)

  const strength = evaluatePasswordStrength(exportPassphrase)
  const passphrasesMatch =
    exportPassphrase.length > 0 && exportPassphrase === confirmPassphrase
  const isPassphraseValid =
    exportPassphrase.length >= 16 && passphrasesMatch && strength.score >= 3
  const canExport =
    masterPassword.length > 0 && isPassphraseValid && !isExporting

  async function handleExport(e: React.FormEvent) {
    e.preventDefault()
    if (!canExport) return

    setIsExporting(true)
    setProgressStatus("Starting export...")
    setProgressPercent(0)

    try {
      const blob = await exportVault({
        masterPassword,
        exportPassphrase,
        onProgress: (status, percent) => {
          setProgressStatus(status)
          setProgressPercent(percent)
        },
      })

      // Trigger browser download
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      const dateStr = new Date().toISOString().slice(0, 10)
      a.href = url
      a.download = `cipher-export-${dateStr}.cipher`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 60_000)

      toast.success("Vault backup exported successfully!")
      setOpen(false)
      setMasterPassword("")
      setExportPassphrase("")
      setConfirmPassphrase("")
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to export vault"
      toast.error(msg)
    } finally {
      setIsExporting(false)
      setProgressStatus("")
      setProgressPercent(0)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2">
          <Download className="h-4 w-4" />
          Export Vault (.cipher)
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <form onSubmit={handleExport} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <HardDriveDownload className="h-5 w-5 text-primary" />
              Export Encrypted Vault
            </DialogTitle>
            <DialogDescription>
              Generates a self-contained, portable{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                .cipher
              </code>{" "}
              backup archive containing all entries and file attachments.
            </DialogDescription>
          </DialogHeader>

          <Alert className="border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200">
            <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <AlertTitle className="text-xs font-semibold">
              Offline Threat Model
            </AlertTitle>
            <AlertDescription className="text-xs leading-relaxed">
              Backups sit in cold storage where offline brute-force attacks are
              the main threat. Choose a distinct passphrase with at least 16
              characters, and{" "}
              <strong>store it separately from the backup file</strong>.
            </AlertDescription>
          </Alert>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="master-password">Confirm Master Password</Label>
              <Input
                id="master-password"
                type="password"
                placeholder="Enter current master password"
                value={masterPassword}
                onChange={(e) => setMasterPassword(e.target.value)}
                disabled={isExporting}
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="export-passphrase">
                  Dedicated Export Passphrase
                </Label>
                <span className="text-[11px] text-muted-foreground">
                  Min 16 characters
                </span>
              </div>
              <Input
                id="export-passphrase"
                type="password"
                placeholder="Unique backup passphrase"
                value={exportPassphrase}
                onChange={(e) => setExportPassphrase(e.target.value)}
                disabled={isExporting}
                required
              />
              {exportPassphrase.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="flex h-1.5 gap-1">
                    {[0, 1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className={`h-full flex-1 rounded-full ${
                          strength.score >= step
                            ? strength.score <= 1
                              ? "bg-destructive"
                              : strength.score === 2
                                ? "bg-amber-500"
                                : "bg-emerald-500"
                            : "bg-muted"
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {exportPassphrase.length < 16
                      ? `Must be at least 16 characters (${exportPassphrase.length}/16)`
                      : strength.score < 3
                        ? "Passphrase is too simple. Use multiple words or random phrases."
                        : "Strong passphrase for cold backup storage"}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirm-passphrase">
                Confirm Export Passphrase
              </Label>
              <Input
                id="confirm-passphrase"
                type="password"
                placeholder="Re-enter backup passphrase"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                disabled={isExporting}
                required
              />
              {confirmPassphrase.length > 0 && !passphrasesMatch && (
                <p className="text-[11px] text-destructive">
                  Passphrases do not match
                </p>
              )}
            </div>
          </div>

          {isExporting && (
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

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              disabled={isExporting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!canExport}>
              {isExporting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Exporting...
                </>
              ) : (
                "Download Backup"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

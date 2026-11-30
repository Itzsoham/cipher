"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"

import { authClient } from "@/lib/auth-client"
import { totpCode } from "@/lib/validation"

const totpSchema = z.object({ code: totpCode })
const backupSchema = z.object({ code: z.string().trim().min(1, "Enter a backup code.") })

export default function TwoFactorPage() {
  const router = useRouter()
  const [useBackup, setUseBackup] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const form = useForm<{ code: string }>({
    resolver: zodResolver(useBackup ? backupSchema : totpSchema),
    defaultValues: { code: "" },
  })

  async function onSubmit({ code }: { code: string }) {
    setError(null)
    setSubmitting(true)
    try {
      const { error } = useBackup
        ? await authClient.twoFactor.verifyBackupCode({ code })
        : await authClient.twoFactor.verifyTotp({ code })
      if (error) {
        setError(error.message ?? "That code did not work.")
        return
      }
      router.push("/vault")
      router.refresh()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-form">
        <div className="cl-progress">
          <i data-on="1" /><i data-on="1" /><i data-on="1" />
        </div>
        <h3 className="auth-title">Enter your code</h3>
        <p className="auth-lede">
          {useBackup
            ? "Enter one of your backup codes."
            : "Open your authenticator app and enter the 6-digit code."}
        </p>

        {error && (
          <div role="alert" className="mb-4 border-l-2 p-3 font-mono text-[11px]" style={{ borderColor: "var(--accent)", background: "var(--surface)", color: "var(--accent-text)" }}>
            {error}
          </div>
        )}

        <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <div className="cl-field">
            <label className="cl-label" htmlFor="tf-code">
              {useBackup ? "Backup code" : "Authentication code"}
            </label>
            <input
              id="tf-code"
              className="cl-input"
              autoComplete="one-time-code"
              inputMode={useBackup ? "text" : "numeric"}
              style={{ fontSize: "18px", letterSpacing: ".32em" }}
              {...form.register("code")}
            />
            {form.formState.errors.code && <p className="cl-err">{form.formState.errors.code.message}</p>}
          </div>

          <button className="cl-btn-solid" type="submit" disabled={submitting}>
            {submitting ? "Verifying…" : "Verify"}
          </button>

          <p className="cl-alt" style={{ marginTop: 16 }}>
            <button
              type="button"
              className="cl-link"
              style={{ background: "none", border: "none", borderBottom: "1px solid var(--hair)", cursor: "pointer", fontFamily: "var(--font-mono)", fontSize: "10px", letterSpacing: ".08em", textTransform: "uppercase", color: "var(--ink-3)", padding: 0 }}
              onClick={() => { setUseBackup(v => !v); setError(null); form.reset({ code: "" }) }}
            >
              {useBackup ? "Use authenticator app" : "Use a backup code"}
            </button>
          </p>
        </form>
      </div>

      <aside className="auth-side">
        <div className="cl-stamp">Attempts</div>
        <dl className="cl-info-dl">
          <div><span>Remaining</span><span>5 of 5</span></div>
          <div><span>Window</span><span>60 seconds</span></div>
          <div><span>Server sees</span><span>The code, briefly</span></div>
        </dl>
        <div className="cl-foot">
          <span>Vault stays locked</span>
          <span>2FA is not vault 2FA</span>
        </div>
      </aside>
    </div>
  )
}

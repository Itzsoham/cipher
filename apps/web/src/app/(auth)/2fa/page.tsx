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

      <style>{`
        .auth-shell { display: grid; grid-template-columns: minmax(0,1fr) 372px; min-height: calc(100svh - 68px); }
        .auth-form  { padding: 32px 36px 34px; border-right: 1px solid var(--hair); }
        .auth-side  { padding: 32px 26px; background: var(--surface); }
        .auth-title { margin: 0 0 6px; font-size: 24px; font-weight: 800; letter-spacing: -.035em; text-transform: uppercase; }
        .auth-lede  { margin: 0 0 26px; max-width: 52ch; font-size: 13px; line-height: 1.6; color: var(--ink-2); }
        .cl-field   { margin-bottom: 18px; }
        .cl-label   { display: block; margin-bottom: 7px; font-family: var(--font-mono); font-size: 9.5px; letter-spacing: .16em; text-transform: uppercase; color: var(--ink-3); }
        .cl-input   { width: 100%; border: 1px solid var(--ink); background: var(--well); color: var(--ink); padding: 11px 12px; font-family: var(--font-mono); font-size: 12.5px; letter-spacing: .02em; outline: none; }
        .cl-input:focus { outline: 2px solid var(--ink); outline-offset: -1px; }
        .cl-err     { margin: 7px 0 0; font-family: var(--font-mono); font-size: 9.5px; letter-spacing: .06em; color: var(--accent-text); }
        .cl-btn-solid { width: 100%; padding: 13px 18px; background: var(--ink); color: var(--paper); font-family: var(--font-mono); font-size: 10.5px; letter-spacing: .18em; text-transform: uppercase; border: none; cursor: pointer; transition: background-color .15s; }
        .cl-btn-solid:hover:not(:disabled) { background: var(--accent); }
        .cl-btn-solid:disabled { background: var(--surface); color: var(--ink-3); border: 1px solid var(--hair); cursor: not-allowed; }
        .cl-alt     { margin: 20px 0 0; font-family: var(--font-mono); font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--ink-3); }
        .cl-link    { color: inherit; border-bottom: 1px solid var(--hair); text-decoration: none; }
        .cl-stamp   { font-family: var(--font-mono); font-size: 9px; letter-spacing: .2em; text-transform: uppercase; color: var(--ink-3); margin-bottom: 12px; }
        .cl-info-dl > div { display: flex; justify-content: space-between; gap: 14px; padding: 9px 0; border-bottom: 1px solid var(--hair); font-family: var(--font-mono); font-size: 10px; letter-spacing: .08em; text-transform: uppercase; }
        .cl-info-dl > div span:first-child { color: var(--ink-3); }
        .cl-info-dl > div span:last-child { text-align: right; }
        .cl-foot    { margin-top: 20px; padding-top: 12px; border-top: 1px solid var(--hair); display: flex; gap: 10px 22px; flex-wrap: wrap; font-family: var(--font-mono); font-size: 9px; letter-spacing: .1em; text-transform: uppercase; color: var(--ink-3); }
        .cl-progress { display: flex; gap: 4px; margin-bottom: 22px; }
        .cl-progress i { flex: 1; height: 3px; background: var(--hair); font-style: normal; }
        .cl-progress i[data-on="1"] { background: var(--ink); }
        @media (max-width: 860px) {
          .auth-shell { grid-template-columns: minmax(0,1fr); }
          .auth-form  { border-right: none; border-bottom: 1px solid var(--hair); }
        }
      `}</style>
    </div>
  )
}

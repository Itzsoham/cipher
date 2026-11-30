"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"

import { email } from "@/lib/validation"

const schema = z.object({ email })

function ForgotPasswordInner() {
  const searchParams = useSearchParams()
  const prefillEmail = searchParams.get("email") ?? ""

  const [sentEmail, setSentEmail] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { email: prefillEmail },
  })

  useEffect(() => {
    if (prefillEmail) {
      form.setValue("email", prefillEmail)
    }
  }, [prefillEmail, form])

  async function onSubmit(values: z.infer<typeof schema>) {
    setError(null)
    setSubmitting(true)
    try {
      const res = await fetch("/api/account/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: values.email }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        setError(data.error ?? "Could not send the reset email.")
        return
      }
      setSentEmail(values.email)
    } catch {
      setError("Network error while sending reset link.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-form">
        <h3 className="auth-title">Reset your password</h3>
        <p className="auth-lede">
          Enter your email and we will send a reset link. This changes the
          account password only — your vault stays sealed exactly as it is.
        </p>

        {sentEmail ? (
          <div>
            <div className="cl-notice">
              <b>Reset link sent</b>
              A reset link is on its way to <strong>{sentEmail}</strong>. Open
              the link in your inbox to set a new account password.
            </div>
            <p className="cl-alt">
              <Link href="/sign-in" className="cl-link">
                Back to sign in
              </Link>
            </p>
          </div>
        ) : (
          <>
            {error && (
              <div
                role="alert"
                className="mb-4 border-l-2 p-3 font-mono text-[11px]"
                style={{
                  borderColor: "var(--accent)",
                  background: "var(--surface)",
                  color: "var(--accent-text)",
                }}
              >
                {error}
              </div>
            )}
            <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
              <div className="cl-field">
                <label className="cl-label" htmlFor="fp-email">
                  Email
                </label>
                <input
                  id="fp-email"
                  className="cl-input"
                  type="email"
                  autoComplete="email"
                  {...form.register("email")}
                />
                {form.formState.errors.email && (
                  <p className="cl-err">{form.formState.errors.email.message}</p>
                )}
              </div>
              <button
                className="cl-btn-solid"
                type="submit"
                disabled={submitting}
              >
                {submitting ? "Sending…" : "Send reset link"}
              </button>
              <p className="cl-alt">
                Remembered it?{" "}
                <Link href="/sign-in" className="cl-link">
                  Sign in
                </Link>
              </p>
            </form>
          </>
        )}
      </div>

      <aside className="auth-side">
        <div>
          <div className="cl-stamp">What this does not do</div>
          <dl className="cl-info-dl">
            <div>
              <span>Master password</span>
              <span>Untouched</span>
            </div>
            <div>
              <span>Vault entries</span>
              <span>Untouched</span>
            </div>
            <div>
              <span>Recovery key</span>
              <span>Still required</span>
            </div>
            <div>
              <span>Sessions</span>
              <span>Revoked on reset</span>
            </div>
          </dl>
        </div>
        <div className="cl-foot">
          <span>Lost the master password instead?</span>
          <span>Use the recovery key</span>
        </div>
      </aside>
    </div>
  )
}

export default function ForgotPasswordPage() {
  return (
    <Suspense>
      <ForgotPasswordInner />
    </Suspense>
  )
}

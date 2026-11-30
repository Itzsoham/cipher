"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"

import { authClient } from "@/lib/auth-client"
import { email } from "@/lib/validation"

const schema = z.object({
  email,
  password: z.string().min(1, "Enter your password."),
})

export function SignInForm({
  next,
  notice,
  initError,
}: {
  next: string
  notice?: string | null
  initError?: string | null
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(initError ?? null)
  const [submitting, setSubmitting] = useState(false)
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  })
  const watchedEmail = form.watch("email").trim()

  async function onSubmit(values: z.infer<typeof schema>) {
    setError(null)
    setSubmitting(true)
    try {
      const { data, error } = await authClient.signIn.email(values)
      if (error) {
        setError(
          error.code === "EMAIL_NOT_VERIFIED"
            ? "Verify your email before signing in. Check your inbox for the link."
            : (error.message ?? "Sign-in failed.")
        )
        return
      }
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) return
      router.push(next)
      router.refresh()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-form">
        <h3 className="auth-title">Sign in</h3>
        <p className="auth-lede">
          This is your account password. It is not your master password and it
          can never open the vault.
        </p>

        {notice && (
          <div className="cl-notice">
            <b>Notice</b>
            {notice}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 border-l-2 p-3 font-mono text-[11px] leading-relaxed"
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
            <label className="cl-label" htmlFor="si-email">
              Email
            </label>
            <input
              id="si-email"
              className="cl-input"
              type="email"
              autoComplete="email"
              {...form.register("email")}
            />
            {form.formState.errors.email && (
              <p className="cl-err">{form.formState.errors.email.message}</p>
            )}
          </div>

          <div className="cl-field">
            <label className="cl-label" htmlFor="si-pass">
              Password
            </label>
            <input
              id="si-pass"
              className="cl-input"
              type="password"
              autoComplete="current-password"
              {...form.register("password")}
            />
            <p className="cl-help">
              Minimum 12 characters. Reset by email — the vault is untouched by
              a reset.
            </p>
            {form.formState.errors.password && (
              <p className="cl-err">{form.formState.errors.password.message}</p>
            )}
          </div>

          <button className="cl-btn-solid" type="submit" disabled={submitting}>
            {submitting ? "Signing in…" : "Sign in"}
          </button>

          <p className="cl-alt">
            Forgot it?{" "}
            <Link
              href={
                watchedEmail
                  ? `/forgot-password?email=${encodeURIComponent(watchedEmail)}`
                  : "/forgot-password"
              }
              className="cl-link"
            >
              Reset by email
            </Link>
            {" · "}
            No account yet?{" "}
            <Link href="/sign-up" className="cl-link">
              Sign up
            </Link>
          </p>
        </form>
      </div>

      <aside className="auth-side">
        <div className="cl-stamp">Session record</div>
        <dl className="cl-info-dl">
          <div>
            <span>Transport</span>
            <span>TLS · hsts</span>
          </div>
          <div>
            <span>Rate limit</span>
            <span>5 / 60 s</span>
          </div>
          <div>
            <span>Verification</span>
            <span>Required</span>
          </div>
          <div>
            <span>Vault state</span>
            <span>Unknown until unlock</span>
          </div>
          <div>
            <span>Key exchange</span>
            <span>None. The key never moves.</span>
          </div>
        </dl>
        <div className="cl-foot">
          <span>CSP nonce per request</span>
          <span>frame-ancestors none</span>
        </div>
      </aside>
    </div>
  )
}

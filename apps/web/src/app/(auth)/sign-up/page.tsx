"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"

import { authClient } from "@/lib/auth-client"
import { email, newPassword } from "@/lib/validation"

const schema = z
  .object({ email, password: newPassword, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "Passwords do not match.",
  })

export default function SignUpPage() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "", confirm: "" },
  })

  async function onSubmit(values: z.infer<typeof schema>) {
    setError(null)
    setSubmitting(true)
    try {
      const { error } = await authClient.signUp.email({
        email: values.email,
        password: values.password,
        name: values.email.split("@")[0] ?? values.email,
        callbackURL: "/sign-in?verified=1",
      })
      if (error) {
        setError(error.message ?? "Sign-up failed.")
        return
      }
      router.push(`/verify-email?email=${encodeURIComponent(values.email)}`)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-form">
        <h3 className="auth-title">Create account</h3>
        <p className="auth-lede">
          Your email must be on the allowlist. Nothing about your vault is
          created until you set a master password on the next screen.
        </p>

        {error && (
          <div
            role="alert"
            className="mb-4 border-l-2 p-3 font-mono text-[11px] leading-relaxed"
            style={{ borderColor: "var(--accent)", background: "var(--surface)", color: "var(--accent-text)" }}
          >
            {error}
          </div>
        )}

        <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <div className="cl-field">
            <label className="cl-label" htmlFor="su-email">Email</label>
            <input id="su-email" className="cl-input" type="email" autoComplete="email" {...form.register("email")} />
            {form.formState.errors.email && <p className="cl-err">{form.formState.errors.email.message}</p>}
          </div>

          <div className="cl-field">
            <label className="cl-label" htmlFor="su-p1">Account password</label>
            <input id="su-p1" className="cl-input" type="password" autoComplete="new-password" {...form.register("password")} />
            <p className="cl-help">At least 12 characters. This is not your master password.</p>
            {form.formState.errors.password && <p className="cl-err">{form.formState.errors.password.message}</p>}
          </div>

          <div className="cl-field">
            <label className="cl-label" htmlFor="su-p2">Confirm password</label>
            <input id="su-p2" className="cl-input" type="password" autoComplete="new-password" {...form.register("confirm")} />
            {form.formState.errors.confirm && <p className="cl-err">{form.formState.errors.confirm.message}</p>}
          </div>

          <button className="cl-btn-solid" type="submit" disabled={submitting}>
            {submitting ? "Creating account…" : "Create account"}
          </button>

          <p className="cl-alt">
            Already registered?{" "}
            <Link href="/sign-in" className="cl-link">Sign in</Link>
          </p>
        </form>
      </div>

      <aside className="auth-side">
        <div className="cl-stamp">Before you continue</div>
        <dl className="cl-info-dl">
          <div><span>Account password</span><span>Resettable by email</span></div>
          <div><span>Master password</span><span>Not resettable at all</span></div>
          <div><span>They must differ</span><span>Enforced at setup</span></div>
          <div><span>Mail transport</span><span>Resend</span></div>
        </dl>
        <div className="cl-foot">
          <span>Argon2id is never used here</span>
          <span>The vault key stays in the browser</span>
        </div>
      </aside>
    </div>
  )
}

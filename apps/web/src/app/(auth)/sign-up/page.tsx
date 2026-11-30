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

      <AuthShellStyles />
    </div>
  )
}

function AuthShellStyles() {
  return (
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
      .cl-input::placeholder { color: var(--ink-3); }
      .cl-help    { margin: 7px 0 0; font-family: var(--font-mono); font-size: 9.5px; letter-spacing: .06em; color: var(--ink-3); }
      .cl-err     { margin: 7px 0 0; font-family: var(--font-mono); font-size: 9.5px; letter-spacing: .06em; color: var(--accent-text); }
      .cl-btn-solid { width: 100%; padding: 13px 18px; background: var(--ink); color: var(--paper); font-family: var(--font-mono); font-size: 10.5px; letter-spacing: .18em; text-transform: uppercase; border: none; cursor: pointer; transition: background-color .15s; }
      .cl-btn-solid:hover:not(:disabled) { background: var(--accent); }
      .cl-btn-solid:disabled { background: var(--surface); color: var(--ink-3); border: 1px solid var(--hair); cursor: not-allowed; }
      .cl-btn-line { width: 100%; padding: 12px 18px; border: 1px solid var(--ink); background: none; color: var(--ink); font-family: var(--font-mono); font-size: 10.5px; letter-spacing: .18em; text-transform: uppercase; cursor: pointer; transition: background-color .15s, color .15s; }
      .cl-btn-line:hover { background: var(--ink); color: var(--paper); }
      .cl-alt     { margin: 20px 0 0; font-family: var(--font-mono); font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--ink-3); }
      .cl-link    { color: inherit; border-bottom: 1px solid var(--hair); text-decoration: none; }
      .cl-link:hover { color: var(--ink); border-bottom-color: var(--ink); }
      .cl-stamp   { font-family: var(--font-mono); font-size: 9px; letter-spacing: .2em; text-transform: uppercase; color: var(--ink-3); margin-bottom: 12px; }
      .cl-info-dl > div { display: flex; justify-content: space-between; gap: 14px; padding: 9px 0; border-bottom: 1px solid var(--hair); font-family: var(--font-mono); font-size: 10px; letter-spacing: .08em; text-transform: uppercase; }
      .cl-info-dl > div span:first-child { color: var(--ink-3); }
      .cl-info-dl > div span:last-child { text-align: right; }
      .cl-foot    { margin-top: 20px; padding-top: 12px; border-top: 1px solid var(--hair); display: flex; gap: 10px 22px; flex-wrap: wrap; font-family: var(--font-mono); font-size: 9px; letter-spacing: .1em; text-transform: uppercase; color: var(--ink-3); }
      .cl-notice  { border: 1px solid var(--hair); border-left: 2px solid var(--accent); padding: 13px 15px; font-size: 12.5px; line-height: 1.6; color: var(--ink-2); margin-bottom: 18px; }
      .cl-notice b { display: block; margin-bottom: 5px; font-family: var(--font-mono); font-size: 9.5px; letter-spacing: .18em; text-transform: uppercase; color: var(--ink); font-weight: 500; }
      .cl-keybox  { border: 1px solid var(--ink); padding: 20px; font-family: var(--font-mono); font-size: 15px; line-height: 1.9; letter-spacing: .08em; word-break: break-all; text-align: center; margin-bottom: 14px; }
      .cl-btn-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 20px; }
      .cl-progress { display: flex; gap: 4px; margin-bottom: 22px; }
      .cl-progress i { flex: 1; height: 3px; background: var(--hair); font-style: normal; }
      .cl-progress i[data-on="1"] { background: var(--ink); }
      .cl-check   { display: flex; gap: 10px; align-items: flex-start; margin-top: 14px; margin-bottom: 20px; font-family: var(--font-mono); font-size: 10px; line-height: 1.6; letter-spacing: .04em; color: var(--ink-2); cursor: pointer; }
      .cl-box     { width: 15px; height: 15px; border: 1px solid var(--ink); flex: none; margin-top: 1px; display: grid; place-items: center; font-size: 10px; }
      .cl-meter   { display: flex; gap: 4px; margin: 10px 0 0; }
      .cl-meter i { flex: 1; height: 3px; background: var(--hair); font-style: normal; }
      .cl-meter i[data-on="1"] { background: var(--ink); }
      .cl-meter i[data-on="2"] { background: var(--accent-text); }
      @media (max-width: 860px) {
        .auth-shell { grid-template-columns: minmax(0,1fr); }
        .auth-form  { border-right: none; border-bottom: 1px solid var(--hair); }
      }
    `}</style>
  )
}

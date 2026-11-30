"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"

import { authClient } from "@/lib/auth-client"
import { newPassword } from "@/lib/validation"

const schema = z
  .object({ password: newPassword, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "Passwords do not match.",
  })

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { password: "", confirm: "" },
  })

  async function onSubmit(values: z.infer<typeof schema>) {
    setError(null)
    setSubmitting(true)
    try {
      const { error } = await authClient.resetPassword({ newPassword: values.password, token })
      if (error) {
        setError(error.message ?? "Could not reset the password.")
        return
      }
      router.push("/sign-in?reset=1")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      {error && (
        <div role="alert" className="mb-4 border-l-2 p-3 font-mono text-[11px]" style={{ borderColor: "var(--accent)", background: "var(--surface)", color: "var(--accent-text)" }}>
          {error}
        </div>
      )}
      <div className="cl-field">
        <label className="cl-label" htmlFor="rp-p1">New password</label>
        <input id="rp-p1" className="cl-input" type="password" autoComplete="new-password" {...form.register("password")} />
        <p className="cl-help">At least 12 characters. Must differ from your master password.</p>
        {form.formState.errors.password && <p className="cl-err">{form.formState.errors.password.message}</p>}
      </div>
      <div className="cl-field">
        <label className="cl-label" htmlFor="rp-p2">Confirm new password</label>
        <input id="rp-p2" className="cl-input" type="password" autoComplete="new-password" {...form.register("confirm")} />
        {form.formState.errors.confirm && <p className="cl-err">{form.formState.errors.confirm.message}</p>}
      </div>
      <button className="cl-btn-solid" type="submit" disabled={submitting}>
        {submitting ? "Updating…" : "Update password"}
      </button>
    </form>
  )
}

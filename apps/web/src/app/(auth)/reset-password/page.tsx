import Link from "next/link"

import { ResetPasswordForm } from "./reset-password-form"

export default async function ResetPasswordPage({
  searchParams,
}: PageProps<"/reset-password">) {
  const params = await searchParams
  const token = Array.isArray(params.token) ? params.token[0] : params.token
  const invalid = !token || Boolean(params.error)

  return (
    <div className="auth-shell">
      <div className="auth-form">
        <h3 className="auth-title">Set a new password</h3>
        <p className="auth-lede">
          Every active session is signed out when this succeeds. This does not
          change your master password or your vault.
        </p>

        {invalid ? (
          <div
            className="mb-4 border-l-2 p-3 font-mono text-[11px] leading-relaxed"
            style={{
              borderColor: "var(--accent)",
              background: "var(--surface)",
              color: "var(--accent-text)",
            }}
          >
            This reset link is invalid or has expired. Request a new one.
          </div>
        ) : (
          <div className="max-w-[460px]">
            <ResetPasswordForm token={token} />
          </div>
        )}

        <p className="cl-alt">
          <Link href="/sign-in" className="cl-link">
            Back to sign in
          </Link>
        </p>
      </div>

      <aside className="auth-side">
        <div className="cl-stamp">Effect of this action</div>
        <dl className="cl-info-dl">
          <div>
            <span>Sessions</span>
            <span>All revoked</span>
          </div>
          <div>
            <span>Vault key</span>
            <span>Unchanged</span>
          </div>
          <div>
            <span>Two-factor</span>
            <span>Stays on</span>
          </div>
          <div>
            <span>Entries</span>
            <span>Unchanged</span>
          </div>
        </dl>
      </aside>
    </div>
  )
}

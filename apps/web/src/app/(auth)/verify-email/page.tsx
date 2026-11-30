import Link from "next/link"

import { ResendVerification } from "./resend-verification"

export default async function VerifyEmailPage({
  searchParams,
}: PageProps<"/verify-email">) {
  const { email } = await searchParams
  const address = Array.isArray(email) ? email[0] : email

  return (
    <div className="auth-shell">
      <div className="auth-form">
        <div className="cl-progress">
          <i data-on="1" />
          <i />
          <i />
        </div>
        <h3 className="auth-title">Verify your email</h3>
        <p className="auth-lede">
          {address ? (
            <>
              A verification link is on its way to <b>{address}</b>. The account
              exists but cannot sign in until the link is opened.
            </>
          ) : (
            "We sent you a verification link. Open the link to verify your account, then sign in."
          )}
        </p>

        <div className="cl-notice">
          <b>Nothing is lost if it expires</b>
          Request another link. Three per five minutes, then the limiter takes
          over.
        </div>

        {address && (
          <div className="max-w-[460px]">
            <ResendVerification email={address} />
          </div>
        )}

        <p className="cl-alt">
          <Link href="/sign-in" className="cl-link">
            Back to sign in
          </Link>
        </p>
      </div>

      <aside className="auth-side">
        <div className="cl-stamp">Delivery</div>
        <dl className="cl-info-dl">
          <div>
            <span>Transport</span>
            <span>Resend</span>
          </div>
          <div>
            <span>Expires</span>
            <span>60 minutes</span>
          </div>
          <div>
            <span>Status</span>
            <span>Pending</span>
          </div>
        </dl>
        <div className="cl-foot">
          <span>Single use</span>
          <span>Revocable</span>
        </div>
      </aside>
    </div>
  )
}

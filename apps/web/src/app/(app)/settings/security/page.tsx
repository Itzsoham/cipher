import { requireSession } from "@/lib/session"

import { TwoFactorSettings } from "./two-factor-settings"

export default async function SecuritySettingsPage() {
  const { user } = await requireSession()

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-8">
      <div>
        <div className="cl-stamp">Account authentication</div>
        <h1 className="mt-1 text-[26px] font-extrabold tracking-[-0.035em] uppercase">
          Security
        </h1>
        <p className="mt-1 text-[13px] text-[var(--ink-2)]">
          Two-factor login protects your account sign-in. It is separate from
          your master password.
        </p>
      </div>
      <TwoFactorSettings enabled={Boolean(user.twoFactorEnabled)} />
    </div>
  )
}

import Link from "next/link"

import { requireSession } from "@/lib/session"
import { VaultProvider } from "@/contexts/vault-context"
import { ThemeToggle } from "@/components/theme-toggle"
import { HeaderSearchButton } from "@/components/vault/header-search-button"

import { SignOutButton } from "./sign-out-button"

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // proxy.ts only checks that a cookie exists; this verifies the session.
  const { user } = await requireSession()

  return (
    <VaultProvider>
      <div className="flex min-h-svh flex-col bg-[var(--paper)] text-[var(--ink)]">
        <header
          style={{ borderBottom: "2px solid var(--line)" }}
          className="sticky top-0 z-40 flex h-[60px] items-center justify-between gap-4 bg-[var(--paper)] px-6"
        >
          <nav className="flex items-center gap-6">
            <Link
              href="/vault"
              className="flex items-center gap-2.5 font-sans text-[17px] font-black uppercase tracking-[-0.035em] no-underline"
            >
              Cipher
              <span className="font-mono text-[9px] font-normal tracking-[.2em] text-[var(--ink-3)]">
                REV 2.6
              </span>
            </Link>
            <div className="flex items-center gap-1 border-l border-[var(--hair)] pl-5 font-mono text-[10px] tracking-[.14em] uppercase">
              <Link
                href="/vault"
                className="px-3 py-2 text-[var(--ink-2)] no-underline transition-colors hover:text-[var(--ink)]"
              >
                Vault
              </Link>
              <Link
                href="/vault/settings"
                className="px-3 py-2 text-[var(--ink-2)] no-underline transition-colors hover:text-[var(--ink)]"
              >
                Backup
              </Link>
              <Link
                href="/settings/security"
                className="px-3 py-2 text-[var(--ink-2)] no-underline transition-colors hover:text-[var(--ink)]"
              >
                Security
              </Link>
            </div>
          </nav>

          <div className="flex items-center gap-3">
            <HeaderSearchButton />
            <span
              className="hidden font-mono text-[10px] tracking-[.08em] text-[var(--ink-3)] sm:inline"
              data-testid="account-email"
            >
              {user.email}
            </span>
            <ThemeToggle />
            <SignOutButton />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1280px] flex-1">{children}</main>
      </div>
    </VaultProvider>
  )
}

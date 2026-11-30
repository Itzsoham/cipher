import type { ReactNode } from "react"
import Link from "next/link"
import { ThemeToggle } from "@/components/theme-toggle"

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-[var(--surface)]">
      <header
        style={{ borderBottom: "2px solid var(--line)" }}
        className="sticky top-0 z-40 bg-[var(--paper)]"
      >
        <div className="mx-auto flex h-[68px] max-w-[1240px] items-center justify-between px-7">
          <Link
            href="/"
            className="flex items-center gap-2.5 font-sans text-[17px] font-black uppercase tracking-[-0.03em] no-underline"
          >
            Cipher
            <small className="font-mono text-[9px] font-normal tracking-[.2em] text-[var(--ink-3)] uppercase">
              personal vault
            </small>
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <div className="flex flex-1 items-center justify-center px-4 py-6">
        {children}
      </div>
    </div>
  )
}

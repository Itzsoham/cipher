"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { authClient } from "@/lib/auth-client"

export function SignOutButton() {
  const router = useRouter()
  const [pending, setPending] = useState(false)

  async function signOut() {
    setPending(true)
    await authClient.signOut()
    router.push("/sign-in")
    router.refresh()
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={pending}
      className="border border-[var(--ink)] px-3.5 py-2 font-mono text-[10px] tracking-[.16em] uppercase transition-colors hover:bg-[var(--ink)] hover:text-[var(--paper)] disabled:opacity-50"
    >
      Sign out
    </button>
  )
}

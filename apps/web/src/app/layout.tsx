import type { Metadata } from "next"
import { Archivo, Geist_Mono } from "next/font/google"
import { headers } from "next/headers"

import "@cipher/ui/globals.css"
import { Toaster } from "@cipher/ui/components/sonner"

import { ThemeProvider } from "@/components/theme-provider"

const archivo = Archivo({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700", "800", "900"],
})

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export const metadata: Metadata = {
  title: "Cipher",
  description: "A personal, zero-knowledge encrypted vault.",
  referrer: "no-referrer",
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${archivo.variable} ${geistMono.variable}`}
    >
      <body className="font-sans">
        <ThemeProvider nonce={nonce}>
          {children}
          <Toaster
            toastOptions={{
              classNames: {
                toast:
                  "font-mono text-[10px] tracking-[.1em] uppercase rounded-none! border! border-[var(--hair)]! bg-[var(--paper)]! text-[var(--ink)]! shadow-none!",
                success: "border-[var(--ink)]!",
                error: "border-[var(--accent)]! text-[var(--accent-text)]!",
              },
            }}
          />
        </ThemeProvider>
      </body>
    </html>
  )
}

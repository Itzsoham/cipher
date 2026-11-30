"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { ThemeToggle } from "@/components/theme-toggle"

const SAMPLES = [
  { t: "GitHub — Itzsoham", s: "soham@itzsoham.dev", k: "password" },
  { t: "Neon · cipher-dev", s: "neondb_owner", k: "password" },
  { t: "Passport scan", s: "PDF · 2.4 MB", k: "file" },
]

const SEES = [
  ["Entry title", "GitHub Production", "opaque ciphertext", true],
  ["Password", "••••••••••••••••", "opaque ciphertext", true],
  ["File bytes", "passport-scan.pdf · 2.4 MB", "encrypted blob · padded size", true],
  ["Vault key", "in memory, this tab only", "never transmitted", false],
  ["Entry type", "password", "password", false],
  ["Timestamps", "edited 2 h ago", "edited 2 h ago", false],
] as const

const STEPS = [
  {
    t: "Setup — the key is born here",
    p: "Your browser draws 256 random bits: the vault key. Argon2id stretches your master password into a wrapping key, and the vault key is sealed under it with AES-256-GCM. Then the browser forgets the raw bytes.",
    rows: [
      ["KDF", "argon2id · m 65536 KiB · t 3 · p 1"],
      ["Floor / ceiling", "m ≥ 64 MiB · t ≥ 3 · p ≥ 1 / m ≤ 1 GiB · t ≤ 10 · p ≤ 4"],
      ["Recovery wrap", "HKDF-SHA256 from a 256-bit key"],
      ["A wrong password", "fails the GCM tag check — no verifier stored"],
    ],
  },
  {
    t: "Unlock — stretch, unwrap, forget",
    p: "The same Argon2id parameters stretch your password again. If the tag verifies, the session holds a non-extractable key for encrypt and decrypt only. The password itself is never stored.",
    rows: [
      ["Session key", "non-extractable CryptoKey"],
      ["Re-wrap path", "short-lived extractable copy, dropped after use"],
      ["Password", "never sent, never stored"],
      ["Ciphertext bound to", "entry id · user id · type · key version"],
    ],
  },
  {
    t: "Recover — re-wrap, never re-encrypt",
    p: "The recovery key re-wraps the same vault key. Entries and files are untouched, and a fresh recovery key is issued in the same step.",
    rows: [
      ["Changes", "two wrapped copies of one key"],
      ["Entries", "byte-identical, untouched"],
      ["Old recovery key", "destroyed in the same request"],
      ["Account reset", "cannot do this — separate password"],
    ],
  },
  {
    t: "Export — a vault that outlives the server",
    p: "Every entry and blob is re-encrypted in the browser under its own passphrase, with account-free AAD, into an uncompressed .cipher archive. Import verifies everything before it writes a single row.",
    rows: [
      ["Export KDF", "argon2id · m 262144 KiB · t 4 · p 1"],
      ["Passphrase", "≥ 16 chars · zxcvbn ≥ 3 · never stored"],
      ["AAD", '["cipher-export-manifest", 1] — portable'],
      ["Import", "verify phase, then batched atomic commit"],
    ],
  },
]

const FAQ = [
  [
    "What if I forget my master password?",
    "Use the recovery key: it re-wraps the vault key and issues you a fresh key. If the recovery key is gone too, the vault is gone. There is no back door, and no support ticket that can change that.",
  ],
  [
    "What if the database is wiped?",
    "Restore a .cipher export into any empty vault. A raw database snapshot alone cannot work — ciphertext is bound to the entry id and account id, so re-inserted rows would never decrypt.",
  ],
  [
    "Can the people running the server read my passwords?",
    "No. They see entry types, timestamps and padded sizes — the table above. Titles, usernames, notes and file bytes are ciphertext they have no key for.",
  ],
  [
    "Why is one file capped at 25 MB?",
    "Files use single-shot AES-GCM, encrypted in the browser in one pass. Chunked streaming for larger files is on the roadmap, not in the vault.",
  ],
  [
    "What happens when I press lock?",
    "The vault key is dropped, decrypted entries, the search index, all form state and the query cache are cleared, and the tree remounts. Clipboard copies clear after 30 seconds if the tab still holds them.",
  ],
  [
    "How do I delete my account?",
    "By hand, for now: this is a single-user vault and there is no self-service deletion. Remove the database row, then delete the storage prefix for that account.",
  ],
]

const FINAL_WIRE =
  '{"iv":"a71b…e04c","data":"3c9f…f2ab","aad":["cipher-entry",1,"…","…","password",1]}'
const HEX_CHARS = "0123456789abcdef…"
const GEN_CHARS =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!#%&*+-=?"

export function LandingPage() {
  const [navOpen, setNavOpen] = useState(false)
  const [selectedRow, setSelectedRow] = useState(0)
  const [wireText, setWireText] = useState(FINAL_WIRE)
  const [clipLeft, setClipLeft] = useState<number | null>(null)
  const [clipKey, setClipKey] = useState(0)
  const [genText, setGenText] = useState("Jn8Vq3Zt6Rp1Wm4x")
  const [lockSecs, setLockSecs] = useState(300)
  const [activeStep, setActiveStep] = useState(0)
  const [openFaq, setOpenFaq] = useState<number | null>(0)

  // Wire scramble on mount
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const t0 = Date.now()
    const dur = 1100
    let raf = 0
    const tick = () => {
      const p = (Date.now() - t0) / dur
      if (p >= 1) {
        setWireText(FINAL_WIRE)
        return
      }
      let out = ""
      for (let i = 0; i < FINAL_WIRE.length; i++) {
        const ch = FINAL_WIRE[i]!
        out +=
          /[a-z0-9…]/.test(ch) && Math.random() > p
            ? HEX_CHARS[(Math.random() * HEX_CHARS.length) | 0]
            : ch
      }
      setWireText(out)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  // Generator tick
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = setInterval(() => {
      let s = ""
      for (let i = 0; i < 16; i++) {
        s += GEN_CHARS[(Math.random() * GEN_CHARS.length) | 0]
      }
      setGenText(s)
    }, 2600)
    return () => clearInterval(id)
  }, [])

  // Lock countdown
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = setInterval(() => {
      setLockSecs((s) => (s <= 0 ? 300 : s - 1))
    }, 1000)
    return () => clearInterval(id)
  }, [])

  // Clipboard countdown
  useEffect(() => {
    if (clipLeft === null || clipLeft <= 0) return
    const id = setTimeout(() => setClipLeft((c) => (c ? c - 1 : 0)), 1000)
    return () => clearTimeout(id)
  }, [clipLeft])

  async function handleDemoCopy() {
    try {
      await navigator.clipboard.writeText("ghp_9xQm2Lp7Kd4Rb8Tn1Vw6Yc3")
    } catch {
      // Ignore if clipboard blocked
    }
    toast("Copied · clears in 30 s")
    setClipKey((k) => k + 1)
    setClipLeft(30)
  }

  const mm = String(Math.floor(lockSecs / 60)).padStart(2, "0")
  const ss = String(lockSecs % 60).padStart(2, "0")
  const step = STEPS[activeStep]!

  return (
    <div className="min-h-svh bg-[var(--paper)] text-[var(--ink)]">
      {/* Nav */}
      <header className="sticky top-0 z-40 border-b-2 border-[var(--line)] bg-[var(--paper)]">
        <div className="mx-auto flex h-[68px] max-w-[1240px] items-center gap-6 px-7">
          <a
            href="#top"
            className="flex items-center gap-2.5 text-[17px] font-black tracking-[-0.03em] uppercase no-underline"
          >
            Cipher
            <small className="font-mono text-[9px] font-normal tracking-[.2em] text-[var(--ink-3)]">
              personal vault · rev 2.6
            </small>
          </a>

          <nav
            aria-label="Sections"
            className={`${
              navOpen
                ? "absolute top-[68px] right-0 left-0 flex flex-col border-b-2 border-[var(--line)] bg-[var(--paper)] px-5 py-3"
                : "hidden md:flex"
            } ml-auto gap-1 font-mono text-[10px] tracking-[.14em] uppercase`}
          >
            <a
              href="#hides"
              onClick={() => setNavOpen(false)}
              className="px-3 py-2 text-[var(--ink-2)] no-underline hover:text-[var(--ink)]"
            >
              What it hides
            </a>
            <a
              href="#features"
              onClick={() => setNavOpen(false)}
              className="px-3 py-2 text-[var(--ink-2)] no-underline hover:text-[var(--ink)]"
            >
              Features
            </a>
            <a
              href="#crypto"
              onClick={() => setNavOpen(false)}
              className="px-3 py-2 text-[var(--ink-2)] no-underline hover:text-[var(--ink)]"
            >
              Cryptography
            </a>
            <a
              href="#recovery"
              onClick={() => setNavOpen(false)}
              className="px-3 py-2 text-[var(--ink-2)] no-underline hover:text-[var(--ink)]"
            >
              Recovery
            </a>
            <a
              href="#faq"
              onClick={() => setNavOpen(false)}
              className="px-3 py-2 text-[var(--ink-2)] no-underline hover:text-[var(--ink)]"
            >
              Questions
            </a>
          </nav>

          <div className="ml-auto flex items-center gap-2.5 md:ml-0">
            <a
              href="https://github.com/Itzsoham/cipher"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden items-center gap-1.5 border border-[var(--hair)] px-3 py-[9px] font-mono text-[10px] tracking-[.14em] uppercase text-[var(--ink-2)] no-underline transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)] sm:inline-flex"
            >
              ★ Star on GitHub
            </a>
            <ThemeToggle />
            <Link
              href="/sign-in"
              className="inline-flex items-center bg-[var(--ink)] px-[18px] py-[11px] font-mono text-[10.5px] tracking-[.16em] uppercase whitespace-nowrap text-[var(--paper)] no-underline transition-colors hover:bg-[var(--accent)]"
            >
              Open the vault
            </Link>
            <button
              type="button"
              onClick={() => setNavOpen((o) => !o)}
              aria-label="Menu"
              className="grid h-[38px] w-[38px] place-items-center border border-[var(--hair)] font-mono text-[13px] md:hidden"
            >
              ≡
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero */}
        <div className="border-b-2 border-[var(--line)]">
          <div className="mx-auto max-w-[1240px] px-7">
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
              <div className="py-14 lg:py-16">
                <p className="font-mono text-[10px] tracking-[.2em] uppercase text-[var(--ink-3)]">
                  Zero-knowledge · personal vault
                </p>
                <h1 className="mt-3.5 mb-3.5 text-[clamp(40px,5.2vw,72px)] leading-[0.94] font-black tracking-[-0.045em] uppercase">
                  Your secrets,
                  <br />
                  sealed{" "}
                  <span className="text-[var(--accent-text)]">
                    in your browser.
                  </span>
                </h1>
                <p className="mb-7 max-w-[44ch] text-[15px] leading-[1.6] text-[var(--ink-2)]">
                  Passwords, notes and files encrypted on your device. The
                  server stores ciphertext, never plaintext, never your key.
                </p>
                <div className="flex flex-wrap gap-2.5">
                  <Link
                    href="/vault"
                    className="inline-flex items-center bg-[var(--ink)] px-[18px] py-[11px] font-mono text-[10.5px] tracking-[.16em] uppercase text-[var(--paper)] no-underline transition-colors hover:bg-[var(--accent)]"
                  >
                    Open the vault
                  </Link>
                  <Link
                    href="/vault/settings"
                    className="inline-flex items-center border border-[var(--ink)] px-[18px] py-[11px] font-mono text-[10.5px] tracking-[.16em] uppercase no-underline transition-colors hover:bg-[var(--ink)] hover:text-[var(--paper)]"
                  >
                    Read the backup plan
                  </Link>
                </div>
                <p className="mt-5 font-mono text-[9.5px] leading-[2] tracking-[.1em] uppercase text-[var(--ink-3)]">
                  Argon2id{" "}
                  <b className="font-medium text-[var(--ink-2)]">
                    m 64 MiB · t 3 · p 1
                  </b>{" "}
                  · AES-256-GCM{" "}
                  <b className="font-medium text-[var(--ink-2)]">96-bit IV</b>{" "}
                  · HKDF-SHA256 recovery ·{" "}
                  <b className="font-medium text-[var(--ink-2)]">
                    auto-lock 05:00
                  </b>
                </p>
              </div>

              <div className="grid content-center border-t border-[var(--hair)] py-9 lg:border-t-0 lg:border-l lg:py-11 lg:pl-11">
                <div
                  className="max-w-[520px] border border-[var(--ink)] bg-[var(--well)]"
                  aria-label="Live vault preview"
                >
                  <div className="flex items-center justify-between border-b-2 border-[var(--line)] px-4 py-3">
                    <b className="text-[11px] font-extrabold tracking-[.06em] uppercase">
                      Records · 06 / 5000
                    </b>
                    <span className="font-mono text-[9px] tracking-[.14em] text-[var(--ink-3)]">
                      UNLOCKED · 04:12
                    </span>
                  </div>

                  <div>
                    {SAMPLES.map((e, i) => {
                      const active = i === selectedRow
                      return (
                        <button
                          key={e.t}
                          type="button"
                          onClick={() => setSelectedRow(i)}
                          aria-current={active ? "true" : undefined}
                          className={`grid w-full grid-cols-[1fr_auto] gap-x-3.5 gap-y-1 border-b border-[var(--hair)] px-4 py-3 text-left transition-colors ${
                            active
                              ? "bg-[var(--ink)] text-[var(--paper)]"
                              : "hover:bg-[var(--surface)]"
                          }`}
                        >
                          <span className="text-[13px] font-bold tracking-[-0.01em]">
                            {e.t}
                          </span>
                          <span className="row-span-2 self-center font-mono text-[8.5px] tracking-[.14em] uppercase text-[var(--ink-3)]">
                            {e.k}
                          </span>
                          <span className="font-mono text-[9.5px] tracking-[.05em] text-[var(--ink-3)]">
                            {e.s}
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  <div className="px-4 pt-3.5 pb-4">
                    <div className="flex items-center gap-2.5 font-mono text-[12.5px]">
                      <span>••••••••••••••••</span>
                      <button
                        type="button"
                        onClick={handleDemoCopy}
                        className="ml-auto border border-[var(--ink)] px-2.5 py-1 font-mono text-[9px] tracking-[.14em] uppercase transition-colors hover:bg-[var(--ink)] hover:text-[var(--paper)]"
                      >
                        Copy
                      </button>
                    </div>
                    <div className="mt-3">
                      <div className="mb-1.5 flex justify-between font-mono text-[9px] tracking-[.12em] uppercase text-[var(--ink-3)]">
                        <span>Clipboard</span>
                        <span>
                          {clipLeft === null
                            ? "Clears in 30 s"
                            : `Clears in ${clipLeft} s`}
                        </span>
                      </div>
                      <div className="h-[3px] bg-[var(--hair)]">
                        <div
                          key={clipKey}
                          className="h-full origin-left bg-[var(--accent)] transition-transform duration-1000 linear"
                          style={{
                            transform:
                              clipLeft === null
                                ? "scaleX(1)"
                                : `scaleX(${clipLeft / 30})`,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <p className="border-t border-[var(--hair)] px-4 py-3 font-mono text-[10px] leading-[1.9] break-all text-[var(--ink-2)]">
                    <b className="text-[8.5px] font-normal tracking-[.12em] uppercase text-[var(--ink-3)]">
                      Wire · POST /api/vault/entries →
                    </b>
                    <br />
                    <span>{wireText}</span>
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mx-auto max-w-[1240px] px-7">
            <div className="grid grid-cols-2 border-t border-[var(--hair)] lg:grid-cols-4">
              <div className="border-b border-[var(--hair)] px-4 py-3.5 font-mono text-[9.5px] tracking-[.12em] uppercase text-[var(--ink-3)] lg:border-b-0">
                Entries
                <b className="mt-1 block text-[13px] font-medium tracking-[.02em] text-[var(--ink)]">
                  06 of 5,000
                </b>
              </div>
              <div className="border-b border-l border-[var(--hair)] px-4 py-3.5 font-mono text-[9.5px] tracking-[.12em] uppercase text-[var(--ink-3)] lg:border-b-0">
                Files
                <b className="mt-1 block text-[13px] font-medium tracking-[.02em] text-[var(--ink)]">
                  Single-shot · 25 MB
                </b>
              </div>
              <div className="px-4 py-3.5 font-mono text-[9.5px] tracking-[.12em] uppercase text-[var(--ink-3)] lg:border-l lg:border-[var(--hair)]">
                Auto-lock
                <b className="mt-1 block text-[13px] font-medium tracking-[.02em] text-[var(--ink)]">
                  05:00 · all tabs
                </b>
              </div>
              <div className="border-l border-[var(--hair)] px-4 py-3.5 font-mono text-[9.5px] tracking-[.12em] uppercase text-[var(--ink-3)]">
                Backup
                <b className="mt-1 block text-[13px] font-medium tracking-[.02em] text-[var(--ink)]">
                  .cipher · two-phase
                </b>
              </div>
            </div>
          </div>
        </div>

        {/* What the server sees */}
        <section className="border-b border-[var(--hair)] py-18" id="hides">
          <div className="mx-auto max-w-[1240px] px-7">
            <p className="font-mono text-[10px] tracking-[.2em] uppercase text-[var(--ink-3)]">
              The whole product in one table
            </p>
            <h2 className="mt-2.5 mb-2 text-[clamp(26px,3vw,38px)] leading-[0.98] font-extrabold tracking-[-0.035em] uppercase">
              What the server sees
            </h2>
            <p className="max-w-[60ch] text-[14px] leading-[1.62] text-[var(--ink-2)]">
              Entry titles, usernames, passwords and file bytes are ciphertext
              before they leave the tab. The only plaintext on the server is the
              entry type, timestamps and padded size.
            </p>

            <div className="mt-7 grid grid-cols-1 items-start gap-14 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <div className="border-t-2 border-[var(--line)]">
                <div className="grid grid-cols-[150px_1fr_1fr] items-baseline gap-4 border-b border-[var(--hair)] py-3 font-mono text-[9px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                  <span />
                  <span>On your device</span>
                  <span>On the server</span>
                </div>
                {SEES.map(([k, you, srv, op]) => (
                  <div
                    key={k}
                    className="grid grid-cols-1 items-baseline gap-1 border-b border-[var(--hair)] py-3 text-[13px] sm:grid-cols-[150px_1fr_1fr] sm:gap-4"
                  >
                    <span className="font-mono text-[9px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                      {k}
                    </span>
                    <span className="font-semibold tracking-[-0.01em]">
                      {you}
                    </span>
                    <span
                      className={`font-mono text-[11.5px] ${
                        op ? "text-[var(--accent-text)]" : "text-[var(--ink-2)]"
                      }`}
                    >
                      {srv}
                    </span>
                  </div>
                ))}
              </div>

              <div>
                <p className="text-[14px] leading-[1.62] text-[var(--ink-2)]">
                  This is not a policy. It is the shape of the data.
                </p>
                <ul className="mt-6 max-w-[520px] border-t border-[var(--hair)]">
                  {[
                    ["Titles", "stay in the browser"],
                    ["Passwords", "stay in the browser"],
                    ["Vault key", "never transmitted"],
                    ["Entry names", "never indexed server-side"],
                  ].map(([b, rest]) => (
                    <li
                      key={b}
                      className="flex items-baseline gap-3 border-b border-[var(--hair)] py-2.5 font-mono text-[10.5px] tracking-[.08em] uppercase text-[var(--ink-3)]"
                    >
                      <span className="text-[11px] text-[var(--accent-text)]">
                        ✕
                      </span>
                      <span>
                        <b className="font-medium text-[var(--ink-2)]">{b}</b>{" "}
                        {rest}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Features Bento */}
        <section
          className="border-b border-[var(--hair)] bg-[var(--surface)] py-18"
          id="features"
        >
          <div className="mx-auto max-w-[1240px] px-7">
            <h2 className="text-[clamp(26px,3vw,38px)] leading-[0.98] font-extrabold tracking-[-0.035em] uppercase">
              One vault. Every kind of secret.
            </h2>
            <p className="mt-2 max-w-[60ch] text-[14px] leading-[1.62] text-[var(--ink-2)]">
              Passwords, secure notes and files live in the same ledger,
              encrypted under the same vault key, guarded by the same lock.
            </p>

            <div className="mt-7 grid grid-cols-1 gap-px border border-[var(--hair)] bg-[var(--hair)] md:grid-cols-2 lg:grid-cols-[1.15fr_1fr_1fr]">
              <div className="flex min-h-[230px] flex-col justify-end bg-[var(--ink)] p-6 text-[var(--paper)] md:col-span-2 lg:col-span-1 lg:row-span-2">
                <p className="mb-auto pb-4 font-mono text-[9px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                  05:00 remaining
                </p>
                <div className="text-[clamp(48px,5vw,76px)] leading-none font-black tracking-[-0.05em]">
                  {mm}
                  <small className="text-[15px] font-medium tracking-[.1em] text-[var(--ink-3)]">
                    :{ss}
                  </small>
                </div>
                <p className="mt-2 text-[13px] leading-[1.6] text-[var(--ink-3)]">
                  Idle in any tab locks every tab. Entries, search index and
                  form state are purged, and the tree remounts.
                </p>
              </div>

              <div className="flex min-h-[230px] flex-col bg-[var(--paper)] p-6">
                <p className="mb-auto pb-4 font-mono text-[9px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                  Passwords + notes
                </p>
                <h3 className="mb-2 text-[15px] font-extrabold tracking-[-0.01em] uppercase">
                  Read and write, in memory only
                </h3>
                <p className="text-[13px] leading-[1.6] text-[var(--ink-2)]">
                  Encrypted payloads up to 64 KiB. Decrypted rows live in a
                  session store that is dropped on lock.
                </p>
              </div>

              <div className="flex min-h-[230px] flex-col bg-[var(--paper)] p-6">
                <p className="mb-auto pb-4 font-mono text-[9px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                  Generator
                </p>
                <h3 className="mb-2 text-[15px] font-extrabold tracking-[-0.01em] uppercase">
                  Rejection-sampled
                </h3>
                <p className="my-2 font-mono text-[15px] tracking-[.04em]">
                  {genText.slice(0, 12)}
                  <span className="text-[var(--ink-3)]">
                    {genText.slice(12)}
                  </span>
                </p>
                <p className="text-[13px] leading-[1.6] text-[var(--ink-2)]">
                  Built on getRandomValues. No modulo bias, no wordlist
                  passwords pretending to be random.
                </p>
              </div>

              <div className="flex min-h-[230px] flex-col bg-[var(--paper)] p-6">
                <p className="mb-auto pb-4 font-mono text-[9px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                  Files · 25 MB
                </p>
                <h3 className="mb-2 text-[15px] font-extrabold tracking-[-0.01em] uppercase">
                  Encrypted before upload
                </h3>
                <div className="mt-2 flex items-center gap-3 border border-[var(--hair)] px-3.5 py-2.5 font-mono text-[11px]">
                  <span>passport-scan.pdf</span>
                  <span className="h-[3px] flex-1 bg-[var(--hair)]">
                    <span className="block h-full w-3/4 bg-[var(--accent)]" />
                  </span>
                  <span>2.4 MB</span>
                </div>
                <p className="mt-3 text-[13px] leading-[1.6] text-[var(--ink-2)]">
                  Single-shot AES-GCM. The server checks ownership and size
                  before it commits.
                </p>
              </div>

              <div className="flex min-h-[230px] flex-col bg-[var(--paper)] p-6">
                <p className="mb-auto pb-4 font-mono text-[9px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                  Backup
                </p>
                <h3 className="mb-2 text-[15px] font-extrabold tracking-[-0.01em] uppercase">
                  .cipher, portable by design
                </h3>
                <p className="text-[13px] leading-[1.6] text-[var(--ink-2)]">
                  Re-encrypted under its own passphrase. Restores into any empty
                  vault, even after total loss.
                </p>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {[
                [
                  "In-memory search",
                  "Titles, usernames and notes. The index dies with the session.",
                ],
                [
                  "Clipboard, 30 seconds",
                  "Copy overwrites nothing else: the clear only fires if the tab still holds it.",
                ],
                [
                  "Reveal, 10 seconds",
                  "Passwords re-mask themselves. No lingering plain text on screen.",
                ],
                [
                  "Account 2FA",
                  "TOTP at sign-in, separate from anything inside the vault.",
                ],
              ].map(([title, desc]) => (
                <div
                  key={title}
                  className="border-t border-[var(--hair)] pt-3 text-[13px] leading-[1.55] text-[var(--ink-2)]"
                >
                  <b className="mb-1 block font-mono text-[9.5px] font-medium tracking-[.14em] uppercase text-[var(--ink)]">
                    {title}
                  </b>
                  {desc}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Crypto stepper */}
        <section className="border-b border-[var(--hair)] py-18" id="crypto">
          <div className="mx-auto max-w-[1240px] px-7">
            <p className="font-mono text-[10px] tracking-[.2em] uppercase text-[var(--ink-3)]">
              Four operations, one rule
            </p>
            <h2 className="mt-2.5 mb-2 text-[clamp(26px,3vw,38px)] leading-[0.98] font-extrabold tracking-[-0.035em] uppercase">
              The server never sees a key
            </h2>
            <p className="max-w-[60ch] text-[14px] leading-[1.62] text-[var(--ink-2)]">
              The vault key is 256 random bits made in your browser. Everything
              else is wrapping and re-wrapping that key. Data is never
              re-encrypted.
            </p>

            <div className="mt-7 grid grid-cols-1 gap-px border border-[var(--hair)] bg-[var(--hair)] lg:grid-cols-[300px_minmax(0,1fr)]">
              <div className="bg-[var(--paper)]" role="tablist">
                {["Setup", "Unlock", "Recover", "Export"].map((label, i) => (
                  <button
                    key={label}
                    type="button"
                    role="tab"
                    aria-selected={activeStep === i}
                    onClick={() => setActiveStep(i)}
                    className={`flex w-full items-baseline gap-3.5 border-b border-[var(--hair)] px-4.5 py-4.5 text-left transition-colors last:border-b-0 ${
                      activeStep === i
                        ? "bg-[var(--ink)] text-[var(--paper)]"
                        : "hover:bg-[var(--surface)]"
                    }`}
                  >
                    <span className="font-mono text-[11px] text-[var(--ink-3)]">
                      0{i + 1}
                    </span>
                    <b className="text-[14px] font-extrabold tracking-[-0.01em] uppercase">
                      {label}
                    </b>
                  </button>
                ))}
              </div>

              <div className="min-h-[340px] bg-[var(--paper)] p-7">
                <h3 className="mb-2.5 text-[20px] font-extrabold tracking-[-0.02em] uppercase">
                  {step.t}
                </h3>
                <p className="mb-5 max-w-[56ch] text-[13.5px] leading-[1.62] text-[var(--ink-2)]">
                  {step.p}
                </p>
                <div className="border-t-2 border-[var(--line)]">
                  {step.rows.map(([k, v]) => (
                    <div
                      key={k}
                      className="flex justify-between gap-4 border-b border-[var(--hair)] py-2.5 font-mono text-[10.5px] tracking-[.06em]"
                    >
                      <span className="tracking-[.12em] uppercase text-[var(--ink-3)]">
                        {k}
                      </span>
                      <span className="text-right">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Recovery */}
        <section
          className="border-b border-[var(--hair)] bg-[var(--surface)] py-18"
          id="recovery"
        >
          <div className="mx-auto max-w-[1240px] px-7">
            <h2 className="text-[clamp(26px,3vw,38px)] leading-[0.98] font-extrabold tracking-[-0.035em] uppercase">
              Two phases. No half-restored vault.
            </h2>
            <p className="mt-2 max-w-[60ch] text-[14px] leading-[1.62] text-[var(--ink-2)]">
              A database snapshot cannot restore this vault: ciphertext is bound
              to the entry id and account id. The .cipher archive is the restore
              path, and it verifies before it writes.
            </p>

            <div className="mt-7 grid grid-cols-1 gap-px border border-[var(--hair)] bg-[var(--hair)] md:grid-cols-2">
              <div className="bg-[var(--paper)] p-7">
                <p className="font-mono text-[10px] tracking-[.2em] uppercase text-[var(--accent-text)]">
                  Phase 01 · verify
                </p>
                <h3 className="mt-2.5 mb-2 text-[19px] font-extrabold tracking-[-0.02em] uppercase">
                  Read everything, write nothing
                </h3>
                <p className="max-w-[52ch] text-[13px] leading-[1.62] text-[var(--ink-2)]">
                  Schema, KDF bounds, URL schemes, file sizes, archive integrity
                  and every blob tag are checked first.
                </p>
                <ol className="mt-4 border-t border-[var(--hair)]">
                  {[
                    ["manifest.json", "schema + KDF floor and ceiling"],
                    ["blob MAC tags", "every file, verified"],
                    ["quotas", "5,000 entries · 250 MiB storage"],
                    ["zero writes", "until all green"],
                  ].map(([b, r]) => (
                    <li
                      key={b}
                      className="border-b border-[var(--hair)] py-2 font-mono text-[10.5px] tracking-[.04em] text-[var(--ink-2)]"
                    >
                      <b className="font-medium text-[var(--ink)]">{b}</b> — {r}
                    </li>
                  ))}
                </ol>
              </div>

              <div className="bg-[var(--paper)] p-7">
                <p className="font-mono text-[10px] tracking-[.2em] uppercase text-[var(--accent-text)]">
                  Phase 02 · commit
                </p>
                <h3 className="mt-2.5 mb-2 text-[19px] font-extrabold tracking-[-0.02em] uppercase">
                  Batches, atomic where it counts
                </h3>
                <p className="max-w-[52ch] text-[13px] leading-[1.62] text-[var(--ink-2)]">
                  Blobs upload through batched presigns, entries commit in
                  transactions. A failure aborts; nothing half-exists.
                </p>
                <ol className="mt-4 border-t border-[var(--hair)]">
                  {[
                    ["batch-presign", "uploads via short-lived PUTs"],
                    ["batch-import", "entries in transactions"],
                    ["AAD re-bound", "to the new account id"],
                    ["audit", "counts, sizes, failures if any"],
                  ].map(([b, r]) => (
                    <li
                      key={b}
                      className="border-b border-[var(--hair)] py-2 font-mono text-[10.5px] tracking-[.04em] text-[var(--ink-2)]"
                    >
                      <b className="font-medium text-[var(--ink)]">{b}</b> — {r}
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div className="mt-6 border border-[var(--ink)] bg-[var(--well)]">
              <div className="flex justify-between border-b border-[var(--hair)] px-4 py-2.5 font-mono text-[9px] tracking-[.16em] uppercase text-[var(--ink-3)]">
                <span>manifest.json · from a real export</span>
                <span>uncompressed zip</span>
              </div>
              <pre className="overflow-x-auto p-4.5 font-mono text-[11.5px] leading-[1.75] text-[var(--ink-2)]">
                {`exportFormatVersion: `}
                <b className="font-medium text-[var(--ink)]">1</b>
                {`\nkdf: `}
                <b className="font-medium text-[var(--ink)]">
                  argon2id · m 262144 KiB · t 4 · p 1
                </b>
                {`\npassphrase: `}
                <b className="font-medium text-[var(--ink)]">
                  ≥ 16 chars · zxcvbn ≥ 3 · never stored
                </b>
                {`\nentries: `}
                <b className="font-medium text-[var(--ink)]">06</b>
                {` · blobs: `}
                <b className="font-medium text-[var(--ink)]">01 · 2.4 MB</b>
                {`\naad: `}
                <b className="font-medium text-[var(--ink)]">
                  ["cipher-export-manifest", 1]
                </b>
                {` — no user id, no storage keys`}
              </pre>
            </div>
          </div>
        </section>

        {/* Hard limits */}
        <section className="border-b border-[var(--hair)] py-18" id="limits">
          <div className="mx-auto max-w-[1240px] px-7">
            <h2 className="text-[clamp(26px,3vw,38px)] leading-[0.98] font-extrabold tracking-[-0.035em] uppercase">
              Hard limits, stated up front
            </h2>
            <p className="mt-2 max-w-[60ch] text-[14px] leading-[1.62] text-[var(--ink-2)]">
              Single-shot AES-GCM and a personal server shape the edges of the
              product. Here they are, before you commit anything to it.
            </p>
            <div className="mt-7 grid grid-cols-1 gap-x-14 border-t-2 border-[var(--line)] md:grid-cols-2">
              {[
                ["25 MB", "Max file · single-shot AES-GCM"],
                ["5,000", "Max entries per vault"],
                ["64 KiB", "Max encrypted payload per entry"],
                ["250 MiB", "Storage quota, checked before import"],
                ["16 + 3", "Export passphrase: chars, zxcvbn floor"],
                ["24 h", "Orphan sweeps · blobs older than a day"],
              ].map(([val, label]) => (
                <div
                  key={val}
                  className="flex items-baseline justify-between gap-5 border-b border-[var(--hair)] py-3.5"
                >
                  <b className="text-[clamp(22px,2.4vw,30px)] font-black tracking-[-0.04em]">
                    {val}
                  </b>
                  <span className="text-right font-mono text-[10px] tracking-[.12em] uppercase text-[var(--ink-3)]">
                    {label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section
          className="border-b border-[var(--hair)] bg-[var(--surface)] py-18"
          id="faq"
        >
          <div className="mx-auto max-w-[1240px] px-7">
            <h2 className="text-[clamp(26px,3vw,38px)] leading-[0.98] font-extrabold tracking-[-0.035em] uppercase">
              Asked, answered
            </h2>
            <div className="mt-7 border-t-2 border-[var(--line)]">
              {FAQ.map(([q, a], i) => {
                const open = openFaq === i
                return (
                  <div key={q} className="border-b border-[var(--hair)]">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenFaq(open ? null : i)}
                      className="flex w-full items-baseline justify-between gap-5 py-4.5 text-left text-[15px] font-bold tracking-[-0.01em]"
                    >
                      <span>{q}</span>
                      <span
                        className={`flex-none font-mono text-[17px] font-normal text-[var(--ink-3)] transition-transform duration-300 ease-[cubic-bezier(.16,1,.3,1)] ${
                          open ? "rotate-45 text-[var(--ink)]" : ""
                        }`}
                      >
                        +
                      </span>
                    </button>
                    <div
                      className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(.16,1,.3,1)] ${
                        open
                          ? "grid-rows-[1fr] opacity-100"
                          : "grid-rows-[0fr] opacity-0"
                      }`}
                    >
                      <div className="overflow-hidden">
                        <p className="max-w-[66ch] pb-5 text-[13.5px] leading-[1.65] text-[var(--ink-2)]">
                          {a}
                        </p>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* CTA band */}
        <div className="border-b-2 border-[var(--line)] py-20">
          <div className="mx-auto max-w-[1240px] px-7">
            <h2 className="mb-3 text-[clamp(38px,6vw,84px)] leading-[0.92] font-black tracking-[-0.05em] uppercase">
              Seal it.
            </h2>
            <p className="mb-6 max-w-[52ch] text-[14.5px] leading-[1.62] text-[var(--ink-2)]">
              Set a master password, save the recovery key somewhere that is not
              this device, and start with the least important secret.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Link
                href="/sign-up"
                className="inline-flex items-center bg-[var(--ink)] px-[18px] py-[11px] font-mono text-[10.5px] tracking-[.16em] uppercase text-[var(--paper)] no-underline transition-colors hover:bg-[var(--accent)]"
              >
                Open the vault
              </Link>
              <Link
                href="/vault/settings"
                className="inline-flex items-center border border-[var(--ink)] px-[18px] py-[11px] font-mono text-[10.5px] tracking-[.16em] uppercase no-underline transition-colors hover:bg-[var(--ink)] hover:text-[var(--paper)]"
              >
                Read the backup plan
              </Link>
              <a
                href="https://github.com/Itzsoham/cipher"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center border border-[var(--hair)] px-[18px] py-[11px] font-mono text-[10.5px] tracking-[.16em] uppercase text-[var(--ink-2)] no-underline transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
              >
                ★ Star on GitHub ↗
              </a>
            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="py-7 pb-10">
          <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-x-7 gap-y-2.5 px-7 font-mono text-[9.5px] tracking-[.12em] uppercase text-[var(--ink-3)]">
            <span>
              Cipher · rev 2.6 · made by{" "}
              <a
                href="https://itzsoham.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                className="border-b border-[var(--hair)] text-[var(--ink)] no-underline hover:border-[var(--ink)]"
              >
                Soham
              </a>
            </span>
            <span>
              <Link
                href="/vault"
                className="border-b border-[var(--hair)] no-underline hover:border-[var(--ink)] hover:text-[var(--ink)]"
              >
                The vault
              </Link>
              {" · "}
              <Link
                href="/sign-in"
                className="border-b border-[var(--hair)] no-underline hover:border-[var(--ink)] hover:text-[var(--ink)]"
              >
                Sign in
              </Link>
              {" · "}
              <a
                href="https://github.com/Itzsoham/cipher"
                target="_blank"
                rel="noopener noreferrer"
                className="border-b border-[var(--hair)] no-underline hover:border-[var(--ink)] hover:text-[var(--ink)]"
              >
                GitHub ↗
              </a>
              {" · "}
              <a
                href="https://itzsoham.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                className="border-b border-[var(--hair)] no-underline hover:border-[var(--ink)] hover:text-[var(--ink)]"
              >
                itzsoham.vercel.app ↗
              </a>
            </span>
            <span>{new Date().getFullYear()}</span>
          </div>
        </footer>
      </main>
    </div>
  )
}

"use client"

import * as React from "react"
import { copyToClipboard } from "@/lib/vault/clipboard"
import {
  generatePassphrase,
  generatePassword,
} from "@/lib/vault/password-generator"
import { evaluatePasswordStrength } from "@/lib/vault/password-strength"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@cipher/ui/components/dialog"
import { Check, Copy, RefreshCw } from "lucide-react"

interface PasswordGeneratorDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelectPassword?: (password: string) => void
}

export function PasswordGeneratorDialog({
  open,
  onOpenChange,
  onSelectPassword,
}: PasswordGeneratorDialogProps) {
  const [mode, setMode] = React.useState<"characters" | "passphrase">("characters")

  // Character mode settings
  const [length, setLength] = React.useState<number>(20)
  const [useUpper, setUseUpper] = React.useState<boolean>(true)
  const [useLower, setUseLower] = React.useState<boolean>(true)
  const [useNumbers, setUseNumbers] = React.useState<boolean>(true)
  const [useSymbols, setUseSymbols] = React.useState<boolean>(true)
  const [avoidAmbiguous, setAvoidAmbiguous] = React.useState<boolean>(true)

  // Passphrase mode settings
  const [wordCount, setWordCount] = React.useState<number>(6)
  const [separator, setSeparator] = React.useState<string>("-")
  const [capitalize, setCapitalize] = React.useState<boolean>(false)
  const [includeNumber, setIncludeNumber] = React.useState<boolean>(false)

  const [generatedPassword, setGeneratedPassword] = React.useState<string>(() =>
    generatePassword({ length: 20 })
  )
  const [hasCopied, setHasCopied] = React.useState<boolean>(false)

  const handleRegenerate = React.useCallback(() => {
    if (mode === "characters") {
      const pw = generatePassword({
        length,
        uppercase: useUpper,
        lowercase: useLower,
        numbers: useNumbers,
        symbols: useSymbols,
        avoidAmbiguous,
      })
      setGeneratedPassword(pw)
    } else {
      const pw = generatePassphrase({
        wordCount,
        separator,
        capitalize,
        includeNumber,
      })
      setGeneratedPassword(pw)
    }
  }, [
    mode,
    length,
    useUpper,
    useLower,
    useNumbers,
    useSymbols,
    avoidAmbiguous,
    wordCount,
    separator,
    capitalize,
    includeNumber,
  ])


  const strength = React.useMemo(() => {
    return evaluatePasswordStrength(generatedPassword)
  }, [generatedPassword])

  const handleCopy = async () => {
    const success = await copyToClipboard(generatedPassword, { label: "Generated Password" })
    if (success) {
      setHasCopied(true)
      setTimeout(() => setHasCopied(false), 2000)
    }
  }

  const handleApply = () => {
    if (onSelectPassword) {
      onSelectPassword(generatedPassword)
    }
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="border-b-2 border-[var(--line)] pb-3">
          <DialogTitle>Password Generator</DialogTitle>
          <DialogDescription className="font-mono text-[10px] tracking-[.08em] uppercase text-[var(--ink-3)]">
            Unbiased generation · WebCrypto getRandomValues
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 border border-[var(--hair)]">
            <button
              type="button"
              className={`border-r border-[var(--hair)] py-2 font-mono text-[9.5px] tracking-[.12em] uppercase transition-colors ${
                mode === "characters"
                  ? "bg-[var(--ink)] text-[var(--paper)]"
                  : "text-[var(--ink-2)] hover:bg-[var(--surface)]"
              }`}
              onClick={() => setMode("characters")}
            >
              Random Characters
            </button>
            <button
              type="button"
              className={`py-2 font-mono text-[9.5px] tracking-[.12em] uppercase transition-colors ${
                mode === "passphrase"
                  ? "bg-[var(--ink)] text-[var(--paper)]"
                  : "text-[var(--ink-2)] hover:bg-[var(--surface)]"
              }`}
              onClick={() => setMode("passphrase")}
            >
              Diceware Passphrase
            </button>
          </div>

          {/* Generated Result Display */}
          <div className="space-y-2">
            <div className="flex items-stretch border border-[var(--ink)] bg-[var(--well)]">
              <input
                readOnly
                value={generatedPassword}
                spellCheck={false}
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent px-3 py-2.5 font-mono text-[13px] text-[var(--ink)] outline-none select-all"
              />
              <button
                type="button"
                className="border-l border-[var(--hair)] px-2.5 text-[var(--ink-2)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                onClick={handleRegenerate}
                title="Generate new"
              >
                <RefreshCw className="size-3.5" />
              </button>
              <button
                type="button"
                className="border-l border-[var(--hair)] px-2.5 text-[var(--ink-2)] transition-colors hover:bg-[var(--ink)] hover:text-[var(--paper)]"
                onClick={handleCopy}
                title="Copy to clipboard"
              >
                {hasCopied ? (
                  <Check className="size-3.5" />
                ) : (
                  <Copy className="size-3.5" />
                )}
              </button>
            </div>

            {/* Strength Meter Bar */}
            <div>
              <div className="cl-meter">
                {[0, 1, 2, 3].map((level) => (
                  <i
                    key={level}
                    data-on={
                      strength.score > level
                        ? strength.score >= 3
                          ? "1"
                          : "2"
                        : undefined
                    }
                  />
                ))}
              </div>
              <div className="mt-1.5 flex justify-between font-mono text-[9.5px] tracking-[.06em] uppercase text-[var(--ink-3)]">
                <span>Strength score: {strength.score} / 4</span>
                {strength.warning && (
                  <span className="text-[var(--accent-text)]">
                    {strength.warning}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Controls */}
          {mode === "characters" ? (
            <div className="space-y-3 border-t border-[var(--hair)] pt-3">
              <div className="flex items-center justify-between">
                <label htmlFor="length-slider" className="cl-label mb-0">
                  Length: {length} characters
                </label>
              </div>
              <input
                id="length-slider"
                type="range"
                min="8"
                max="64"
                value={length}
                onChange={(e) => setLength(parseInt(e.target.value, 10))}
                className="w-full accent-[var(--ink)]"
              />

              <div className="grid grid-cols-2 gap-2.5 pt-1 font-mono text-[10px] tracking-[.04em] text-[var(--ink-2)]">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={useUpper}
                    onChange={(e) => setUseUpper(e.target.checked)}
                    className="accent-[var(--ink)]"
                  />
                  Uppercase (A-Z)
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={useLower}
                    onChange={(e) => setUseLower(e.target.checked)}
                    className="accent-[var(--ink)]"
                  />
                  Lowercase (a-z)
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={useNumbers}
                    onChange={(e) => setUseNumbers(e.target.checked)}
                    className="accent-[var(--ink)]"
                  />
                  Numbers (0-9)
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={useSymbols}
                    onChange={(e) => setUseSymbols(e.target.checked)}
                    className="accent-[var(--ink)]"
                  />
                  Symbols (!@#$)
                </label>
                <label className="col-span-2 flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={avoidAmbiguous}
                    onChange={(e) => setAvoidAmbiguous(e.target.checked)}
                    className="accent-[var(--ink)]"
                  />
                  Avoid ambiguous characters (0, O, 1, l, I)
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-3 border-t border-[var(--hair)] pt-3">
              <div className="flex items-center justify-between">
                <label htmlFor="words-slider" className="cl-label mb-0">
                  Word count: {wordCount} words (~{wordCount * 10} bits entropy)
                </label>
              </div>
              <input
                id="words-slider"
                type="range"
                min="6"
                max="12"
                value={wordCount}
                onChange={(e) => setWordCount(parseInt(e.target.value, 10))}
                className="w-full accent-[var(--ink)]"
              />

              <div className="grid grid-cols-2 gap-3 pt-1 font-mono text-[10px] tracking-[.04em] text-[var(--ink-2)]">
                <div>
                  <label htmlFor="separator-input" className="cl-label">
                    Separator
                  </label>
                  <input
                    id="separator-input"
                    value={separator}
                    maxLength={3}
                    onChange={(e) => setSeparator(e.target.value)}
                    className="cl-input py-1.5"
                  />
                </div>
                <div className="space-y-2.5 pt-5">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={capitalize}
                      onChange={(e) => setCapitalize(e.target.checked)}
                      className="accent-[var(--ink)]"
                    />
                    Capitalize words
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={includeNumber}
                      onChange={(e) => setIncludeNumber(e.target.checked)}
                      className="accent-[var(--ink)]"
                    />
                    Append number
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="border border-[var(--ink)] px-4 py-2 font-mono text-[10px] tracking-[.16em] uppercase transition-colors hover:bg-[var(--ink)] hover:text-[var(--paper)]"
          >
            Close
          </button>
          {onSelectPassword && (
            <button
              type="button"
              onClick={handleApply}
              className="bg-[var(--ink)] px-4 py-2 font-mono text-[10px] tracking-[.16em] uppercase text-[var(--paper)] transition-colors hover:bg-[var(--accent)]"
            >
              Use Password
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}


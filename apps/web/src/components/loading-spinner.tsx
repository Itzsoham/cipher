import { Loader2 } from "lucide-react"

export function LoadingSpinner({
  label = "Loading...",
  fullScreen = false,
}: {
  label?: string
  fullScreen?: boolean
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-3 font-mono text-[10px] tracking-[.16em] uppercase text-[var(--ink-3)] ${
        fullScreen ? "min-h-svh bg-[var(--paper)]" : "min-h-[50vh]"
      }`}
    >
      <Loader2 className="size-5 animate-spin text-[var(--ink)]" />
      <span>{label}</span>
    </div>
  )
}

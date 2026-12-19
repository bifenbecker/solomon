import { cn } from "../lib/utils"

export function Brand({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-2.5 font-heading text-2xl leading-none font-bold tracking-[0.07em] text-primary",
        className,
      )}
    >
      <svg viewBox="0 0 40 40" className="size-10 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M20 6v26M12 34h16M4 13l16-4 16 4"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="m2 24 6-12 6 12m12 0 6-12 6 12"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M.5 23h15a7.7 7.7 0 0 1-15 0Zm24 0h15a7.7 7.7 0 0 1-15 0Z" className="fill-accent" />
        <path d="m20 1 4 4-4 4-4-4z" fill="currentColor" />
      </svg>
      <span className="truncate">СОЛОМОН</span>
    </span>
  )
}

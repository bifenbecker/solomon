import type { ComponentProps } from "react"
import { LoaderCircle } from "lucide-react"

export function Switch({ checked, ...props }: ComponentProps<"button"> & { checked: boolean }) {
  return (
    <button
      {...props}
      type="button"
      role="switch"
      aria-checked={checked}
      className="group flex h-11 w-13 shrink-0 items-center rounded-full disabled:cursor-not-allowed aria-busy:cursor-progress"
    >
      <span
        aria-hidden="true"
        className="w-full rounded-full bg-input p-0.75 shadow-inner group-aria-checked:bg-accent-border motion-safe:transition-colors motion-safe:duration-200 forced-colors:border"
      >
        <span className="grid size-6.5 place-items-center rounded-full bg-card text-primary shadow-md group-aria-checked:translate-x-5 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out forced-colors:bg-[ButtonText]">
          {props["aria-busy"] && <LoaderCircle className="size-4 motion-safe:animate-spin" />}
        </span>
      </span>
    </button>
  )
}

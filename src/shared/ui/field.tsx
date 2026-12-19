import type { ComponentProps } from "react"
import { Label as LabelPrimitive } from "radix-ui"
import { cn } from "../lib/utils"

export const controlStyle =
  "flex w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-base text-foreground transition-colors placeholder:text-muted-foreground enabled:hover:border-primary focus-visible:border-ring disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70 aria-invalid:border-destructive aria-invalid:outline-destructive"

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      data-slot="input"
      className={cn(
        controlStyle,
        "h-11 file:me-3 file:cursor-pointer file:font-semibold file:text-primary",
        className,
      )}
      {...props}
    />
  )
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(controlStyle, "min-h-24 resize-y", className)}
      {...props}
    />
  )
}

export function Label({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-sm leading-5 font-medium text-primary peer-disabled:opacity-60",
        className,
      )}
      {...props}
    />
  )
}

export function Field({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="field" className={cn("flex min-w-0 flex-col gap-2", className)} {...props} />
}

export function FieldDescription({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />
}

export function FieldError({
  className,
  children,
  errors,
  ...props
}: ComponentProps<"div"> & { errors?: ({ message?: string } | undefined)[] }) {
  const messages = [...new Set(errors?.map((error) => error?.message).filter(Boolean))]
  if (!children && !messages.length) return null
  return (
    <div role="alert" className={cn("text-sm text-destructive", className)} {...props}>
      {children || messages.map((message) => <p key={message}>{message}</p>)}
    </div>
  )
}

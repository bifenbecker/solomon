import type { ComponentProps } from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "../lib/utils"

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn("min-w-0 rounded-xl border bg-card p-4 text-card-foreground shadow-card", className)}
      {...props}
    />
  )
}

const badgeVariants = cva(
  "inline-flex max-w-full items-center gap-1.5 rounded-full border border-transparent px-2.5 py-1 text-xs leading-4 font-medium wrap-anywhere [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-secondary text-secondary-foreground",
        outline: "border-border bg-card text-foreground",
        destructive: "bg-destructive/10 text-destructive",
        success: "bg-accent/15 text-success",
        warning: "bg-warning/10 text-warning",
      },
    },
    defaultVariants: { variant: "default" },
  },
)

export function Badge({
  className,
  variant,
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    render,
    state: { slot: "badge" },
    props: { ...props, className: cn(badgeVariants({ variant }), className) },
  })
}

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      data-slot="skeleton"
      className={cn("relative overflow-hidden rounded-md bg-[#e1ebef]", className)}
      {...props}
    />
  )
}

export function Alert({
  className,
  variant = "default",
  ...props
}: ComponentProps<"div"> & { variant?: "default" | "destructive" }) {
  return (
    <div
      role={variant === "destructive" ? "alert" : "status"}
      className={cn(
        "grid min-w-0 grid-cols-[0_1fr] gap-y-1 rounded-lg border bg-card p-4 text-sm wrap-anywhere has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-3 [&>svg]:row-span-2 [&>svg]:size-5",
        variant === "destructive" ? "border-destructive/30 bg-red-50 text-destructive" : "text-primary",
        className,
      )}
      {...props}
    />
  )
}

export function AlertTitle({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("col-start-2 font-semibold", className)} {...props} />
}

export function AlertDescription({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("col-start-2 leading-relaxed", className)} {...props} />
}

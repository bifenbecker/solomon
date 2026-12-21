"use client"

import type { ComponentProps } from "react"
import { cn } from "../lib/utils"
import { Button } from "./button"
import { Input } from "./field"

export function InputGroup({ children }: ComponentProps<"div">) {
  return (
    <div
      data-slot="input-group"
      className="flex h-11 min-w-0 items-center rounded-lg border border-input bg-card hover:border-primary has-[:focus-visible]:border-ring has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ring has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:outline-destructive has-[[data-align=inline-start]]:[&>input]:pl-1 has-[[data-align=inline-end]]:[&>input]:pr-0"
    >
      {children}
    </div>
  )
}

export function InputGroupInput(props: ComponentProps<"input">) {
  return (
    <Input
      {...props}
      data-slot="input-group-control"
      className={cn("h-full flex-1 border-0 bg-transparent outline-none", props.className)}
    />
  )
}

export function InputGroupAddon({
  align = "inline-start",
  children,
}: {
  align?: "inline-start" | "inline-end"
  children: React.ReactNode
}) {
  return (
    <div
      data-slot="input-group-addon"
      data-align={align}
      className="flex items-center select-none data-[align=inline-start]:order-first data-[align=inline-start]:pl-3"
    >
      {children}
    </div>
  )
}

export function InputGroupText({ children }: ComponentProps<"span">) {
  return <span className="text-foreground">{children}</span>
}

export function InputGroupButton(props: ComponentProps<typeof Button>) {
  return <Button type="button" variant="input" size="icon" {...props} />
}

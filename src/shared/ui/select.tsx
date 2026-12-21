"use client"

import type { ReactNode } from "react"
import { Check, ChevronDown, ChevronUp } from "lucide-react"
import { Select as SelectPrimitive } from "@base-ui/react/select"
import { cn, type StyledProps } from "../lib/utils"
import { controlStyle } from "./field"

export const Select = SelectPrimitive.Root
export const SelectValue = SelectPrimitive.Value
export const SelectGroup = SelectPrimitive.Group

export function SelectField<Value extends string>({
  items,
  value,
  onValueChange,
  disabled,
  children,
}: {
  items: { value: Value; label: string; disabled?: boolean }[]
  value: Value | null
  onValueChange: (value: Value) => void
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <Select<Value>
      items={items}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null && next !== value) onValueChange(next)
      }}
    >
      {children}
      <SelectContent>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value} disabled={item.disabled}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export function SelectTrigger({
  className,
  children,
  ...props
}: StyledProps<SelectPrimitive.Trigger.Props>) {
  return (
    <SelectPrimitive.Trigger
      className={cn(
        controlStyle,
        "min-h-11 items-center justify-between gap-2 text-left data-placeholder:text-muted-foreground [&>span]:truncate",
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon
        render={<ChevronDown className="size-4 shrink-0 text-primary" aria-hidden="true" />}
      />
    </SelectPrimitive.Trigger>
  )
}

export function SelectContent({
  className,
  children,
  alignItemWithTrigger = false,
  align = "start",
  alignOffset,
  side,
  sideOffset = 4,
  collisionPadding = 8,
  ...props
}: StyledProps<SelectPrimitive.Popup.Props> &
  Pick<
    SelectPrimitive.Positioner.Props,
    "alignItemWithTrigger" | "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding"
  >) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        className="isolate z-50"
        alignItemWithTrigger={alignItemWithTrigger}
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
      >
        <SelectPrimitive.Popup
          className={cn(
            "relative max-h-[min(22rem,var(--available-height))] max-w-[calc(100vw-1rem)] min-w-(--anchor-width) overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-panel",
            className,
          )}
          {...props}
        >
          <SelectPrimitive.ScrollUpArrow className="top-0 z-10 flex h-7 w-full items-center justify-center bg-popover">
            <ChevronUp aria-hidden="true" className="size-4" />
          </SelectPrimitive.ScrollUpArrow>
          <SelectPrimitive.List className="max-h-[inherit] scroll-py-7 overflow-y-auto overscroll-contain p-1">
            {children}
          </SelectPrimitive.List>
          <SelectPrimitive.ScrollDownArrow className="bottom-0 z-10 flex h-7 w-full items-center justify-center bg-popover">
            <ChevronDown aria-hidden="true" className="size-4" />
          </SelectPrimitive.ScrollDownArrow>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

export function SelectItem({ className, children, ...props }: StyledProps<SelectPrimitive.Item.Props>) {
  return (
    <SelectPrimitive.Item
      className={cn(
        "relative flex min-h-11 items-center rounded-md py-2 pr-9 pl-3 text-sm wrap-anywhere focus-visible:-outline-offset-2 data-disabled:opacity-50 data-highlighted:bg-secondary data-highlighted:text-primary",
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-3">
        <Check className="size-4 text-success" aria-hidden="true" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

export function SelectLabel({ className, ...props }: StyledProps<SelectPrimitive.GroupLabel.Props>) {
  return (
    <SelectPrimitive.GroupLabel
      className={cn("px-3 py-2 text-xs font-medium text-muted-foreground", className)}
      {...props}
    />
  )
}

export function SelectSeparator({ className, ...props }: StyledProps<SelectPrimitive.Separator.Props>) {
  return <SelectPrimitive.Separator className={cn("my-1 h-px bg-border", className)} {...props} />
}

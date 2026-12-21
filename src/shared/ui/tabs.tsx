"use client"

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cn, type StyledProps } from "../lib/utils"

export function Tabs({ className, ...props }: StyledProps<TabsPrimitive.Root.Props>) {
  return (
    <TabsPrimitive.Root
      className={cn("flex min-w-0 gap-4 data-[orientation=horizontal]:flex-col", className)}
      {...props}
    />
  )
}

export function TabsList({ className, ...props }: StyledProps<TabsPrimitive.List.Props>) {
  return (
    <TabsPrimitive.List
      activateOnFocus
      className={cn(
        "flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-muted p-1 text-muted-foreground data-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}
    />
  )
}

export function TabsTrigger({ className, ...props }: StyledProps<TabsPrimitive.Tab.Props>) {
  return (
    <TabsPrimitive.Tab
      className={cn(
        "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors hover:text-primary focus-visible:-outline-offset-2 disabled:opacity-50 aria-disabled:opacity-50 data-active:bg-card data-active:font-semibold data-active:text-primary data-active:shadow-card [&_svg]:size-4",
        className,
      )}
      {...props}
    />
  )
}

export function TabsContent({ className, ...props }: StyledProps<TabsPrimitive.Panel.Props>) {
  return <TabsPrimitive.Panel className={cn("min-w-0 flex-1 rounded-lg", className)} {...props} />
}

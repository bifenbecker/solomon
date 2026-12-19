"use client"

import type { ComponentProps } from "react"
import { X } from "lucide-react"
import { useTranslations } from "next-intl"
import { AlertDialog as AlertPrimitive, Dialog as DialogPrimitive } from "radix-ui"
import { cn } from "../lib/utils"
import { Button, buttonVariants } from "./button"

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

const overlay = "fixed inset-0 z-50 bg-slate-950/40 transition-opacity duration-150 starting:opacity-0"
const panel =
  "fixed z-50 flex min-w-0 flex-col gap-5 overflow-y-auto overscroll-contain bg-popover p-5 text-popover-foreground shadow-panel transition duration-200 ease-out starting:opacity-0 sm:p-6"
const modal =
  "top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl starting:scale-95"
const title = "font-heading text-2xl leading-tight font-semibold text-primary"
const description = "text-sm leading-relaxed text-muted-foreground wrap-anywhere"

const sheetSides = {
  right: "inset-y-0 right-0 w-full max-w-md starting:translate-x-full",
  left: "inset-y-0 left-0 w-full max-w-md starting:-translate-x-full",
  top: "inset-x-0 top-0 max-h-[95dvh] rounded-b-2xl starting:-translate-y-full",
  bottom: "inset-x-0 bottom-0 max-h-[95dvh] rounded-t-2xl starting:translate-y-full",
}

type PanelProps = ComponentProps<typeof DialogPrimitive.Content> & { showCloseButton?: boolean }
type SheetSide = keyof typeof sheetSides

function Panel({
  children,
  className,
  showCloseButton = true,
  side,
  ...props
}: PanelProps & { side?: SheetSide }) {
  const t = useTranslations("shell")
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlay} />
      <DialogPrimitive.Content
        data-slot={side ? "sheet-content" : "dialog-content"}
        className={cn(
          panel,
          side ? sheetSides[side] : modal,
          side &&
            "pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]",
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute top-2 right-2 sm:top-3 sm:right-3"
              aria-label={t("close")}
            >
              <X className="size-5" aria-hidden="true" />
            </Button>
          </DialogClose>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

export function DialogContent(props: PanelProps) {
  return <Panel {...props} />
}

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1.5 pr-9", className)} {...props} />
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end", className)}
      {...props}
    />
  )
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn(title, className)} {...props} />
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn(description, className)} {...props} />
}

export const Sheet = Dialog
export const SheetTrigger = DialogTrigger
export const SheetClose = DialogClose
export const SheetHeader = DialogHeader
export const SheetTitle = DialogTitle
export const SheetDescription = DialogDescription

export function SheetContent({ side = "right", ...props }: PanelProps & { side?: SheetSide }) {
  return <Panel side={side} {...props} />
}

export function SheetFooter({ className, ...props }: ComponentProps<"div">) {
  return <DialogFooter className={cn("mt-auto", className)} {...props} />
}

export const AlertDialog = AlertPrimitive.Root
export const AlertDialogTrigger = AlertPrimitive.Trigger
export const AlertDialogPortal = AlertPrimitive.Portal
export const AlertDialogFooter = DialogFooter

export function AlertDialogOverlay({
  className,
  ...props
}: ComponentProps<typeof AlertPrimitive.Overlay>) {
  return <AlertPrimitive.Overlay className={cn(overlay, className)} {...props} />
}

export function AlertDialogContent({
  className,
  ...props
}: ComponentProps<typeof AlertPrimitive.Content>) {
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertPrimitive.Content className={cn(panel, modal, "max-w-md", className)} {...props} />
    </AlertDialogPortal>
  )
}

export function AlertDialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <DialogHeader className={cn("pr-0", className)} {...props} />
}

export function AlertDialogTitle({ className, ...props }: ComponentProps<typeof AlertPrimitive.Title>) {
  return <AlertPrimitive.Title className={cn(title, className)} {...props} />
}

export function AlertDialogDescription({
  className,
  ...props
}: ComponentProps<typeof AlertPrimitive.Description>) {
  return <AlertPrimitive.Description className={cn(description, className)} {...props} />
}

export function AlertDialogAction({
  className,
  variant,
  size,
  ...props
}: ComponentProps<typeof AlertPrimitive.Action> &
  Pick<ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <AlertPrimitive.Action className={cn(buttonVariants({ variant, size }), className)} {...props} />
  )
}

export function AlertDialogCancel({
  className,
  variant = "outline",
  size,
  ...props
}: ComponentProps<typeof AlertPrimitive.Cancel> &
  Pick<ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <AlertPrimitive.Cancel className={cn(buttonVariants({ variant, size }), className)} {...props} />
  )
}

"use client"

import { useTranslations } from "next-intl"
import type { ReactNode } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Button,
} from "@/shared/ui"

export function CaseConfirmation({
  title,
  description,
  children,
  busy,
  error,
  disabled,
  destructive,
  onClose,
  onConfirm,
}: {
  title: string
  description: string
  children?: ReactNode
  busy: boolean
  error?: string
  disabled?: boolean
  destructive?: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const t = useTranslations("cases")
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{description}</DialogDescription>
        </DialogHeader>
        {children}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={busy || disabled}
            onClick={onConfirm}
          >
            {busy ? t("working") : title}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import { ApiProblem, problemDetail } from "@/shared/api"
import { useActor } from "@/shared/session"
import {
  Brand,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  FieldError,
  Label,
} from "@/shared/ui"
import { LanguageSelector } from "@/shared/ui/language-selector"
import { addKey } from "./passkey"
import { PasswordInput } from "./password"

export function useFirstKey(onClose: () => void) {
  const t = useTranslations("auth")
  const { deviceId } = useActor()
  const cache = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [needsPassword, setNeedsPassword] = useState(false)
  const [error, setError] = useState("")

  async function enable(password?: string) {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      const offline = await addKey(password, deviceId)
      toast.success(t("enabled"), { description: offline ? undefined : t("onlineOnly") })
      onClose()
      void cache.invalidateQueries({ queryKey: ["auth", "passkeys"] })
      void cache.invalidateQueries({ queryKey: ["devices"] })
    } catch (reason) {
      if (reason instanceof Error && ["AbortError", "NotAllowedError"].includes(reason.name)) {
        toast.info(t("onlineOnly"))
        onClose()
      } else if (!password && reason instanceof ApiProblem && reason.code === "confirmation_failed") {
        setNeedsPassword(true)
        void cache.invalidateQueries({ queryKey: ["auth", "passkeys"] })
      } else {
        const message = problemDetail(reason, t("keyError"))
        setError(message)
        toast.error(message)
      }
    } finally {
      setBusy(false)
    }
  }
  return { busy, needsPassword, enable, error, reset: () => setNeedsPassword(false) }
}

export function KeyOnboarding({ onClose }: { onClose: () => void }) {
  const t = useTranslations("auth")
  const { busy, needsPassword, enable, error } = useFirstKey(onClose)
  function later() {
    toast.info(t("onlineOnly"))
    onClose()
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) later()
      }}
    >
      <DialogContent showCloseButton={false} className="max-w-[29rem]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Brand />
          <LanguageSelector />
        </div>
        <DialogTitle>{t("keyIntro")}</DialogTitle>
        <DialogDescription>{t("keyHelp")}</DialogDescription>
        <form
          method="post"
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            void enable(
              needsPassword ? String(new FormData(event.currentTarget).get("password")) : undefined,
            )
          }}
        >
          {needsPassword && (
            <Field>
              <Label htmlFor="first-password">{t("currentPassword")}</Label>
              <PasswordInput id="first-password" name="password" autoComplete="current-password" />
            </Field>
          )}
          <FieldError>{error}</FieldError>
          <Button className="w-full" disabled={busy} type="submit">
            {t(busy ? "working" : "addKey")}
          </Button>
          <Button className="w-full" disabled={busy} type="button" variant="ghost" onClick={later}>
            {t("later")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

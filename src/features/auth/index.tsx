"use client"

import { useState, type FormEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Fingerprint, KeyRound, Plus } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { api, post, problemDetail } from "@/shared/api"
import { useActor } from "@/shared/session"
import { translate } from "@/features/offline/locale"
import { passkeyRemoved, useOffline } from "@/features/offline/model"
import {
  Button,
  Card,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  Label,
  Skeleton,
} from "@/shared/ui"
import { addKey, authenticate, type Change } from "./passkey"
import { PasswordInput } from "./password"
import { useFirstKey } from "./onboarding"

export { confirmDeviceChange } from "./passkey"
export { AuthForm } from "./form"

type Key = { id: string; name: string | null; createdAt: string }
type Selection = { action: "remove-key"; key: Key } | { action: "add-key" | "change-password" }

export function AuthSettings() {
  const actor = useActor()
  const t = useTranslations("auth")
  const locale = useLocale()
  const cache = useQueryClient()
  const keys = useQuery({
    queryKey: ["auth", "passkeys"],
    queryFn: () => api<Key[]>("/api/auth/passkeys"),
  })
  const [selection, setSelection] = useState<Selection | null>(null)
  const [saving, setSaving] = useState(false)
  const first = useFirstKey(() => choose(null))
  const busy = saving || first.busy
  const { protected: offline } = useOffline()
  const [error, setError] = useState("")
  const hasKeys = !!keys.data?.length
  const labels: Record<Change, string> = {
    "add-key": t(hasKeys ? "backupKey" : "addKey"),
    "remove-key": t(keys.data?.length === 1 ? "disableKey" : "removeKey"),
    "change-password": t("changePassword"),
  }
  function choose(next: Selection | null) {
    setError("")
    first.reset()
    setSelection(next)
  }
  function keyLabel(key: Key) {
    const date = new Date(key.createdAt).toLocaleString(locale, {
      dateStyle: "medium",
      timeStyle: "medium",
    })
    return [key.name, t("keyDate", { date })].filter(Boolean).join(" · ")
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selection || busy) return
    const fields = new FormData(event.currentTarget)
    if (selection.action === "add-key" && !hasKeys) {
      await first.enable(String(fields.get("password")))
      return
    }
    setSaving(true)
    setError("")
    try {
      const { action } = selection
      const password = hasKeys ? await authenticate(action) : String(fields.get("password"))
      if (action === "add-key") await addKey(password)
      else if (selection.action === "remove-key") {
        await post("/api/auth/remove-key", { password, id: selection.key.id })
        await passkeyRemoved(actor).catch(() => toast.error(translate(locale)("failed")))
      } else
        await post("/api/auth/change-password", { password, nextPassword: fields.get("nextPassword") })
      choose(null)
      toast.success(
        t(action === "change-password" ? "changed" : action === "add-key" ? "added" : "removed"),
      )
      if (action !== "change-password")
        await Promise.all([keys.refetch(), cache.invalidateQueries({ queryKey: ["devices"] })])
    } catch (reason) {
      const message = problemDetail(
        reason,
        t(reason instanceof DOMException ? "keyError" : "changeFailed"),
      )
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h2>{t("keyTitle")}</h2>
          {keys.isSuccess && <span>{t(hasKeys ? "on" : "off")}</span>}
        </div>
        <p className="text-sm text-muted-foreground">{t("keyHelp")}</p>
      </div>
      {keys.isPending ? (
        <Skeleton className="h-14" />
      ) : keys.isError ? (
        <div>
          <FieldError>{t("loadFailed")}</FieldError>
          <Button type="button" variant="outline" onClick={() => keys.refetch()}>
            {t("retry")}
          </Button>
        </div>
      ) : (
        <>
          {keys.data.length > 1 && (
            <ul className="divide-y border-y">
              {keys.data.map((key) => (
                <li key={key.id} className="flex items-center gap-3 py-2">
                  <Fingerprint className="size-5 shrink-0 text-primary" aria-hidden="true" />
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <time className="text-sm" dateTime={key.createdAt}>
                      {keyLabel(key)}
                    </time>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`${t("removeKey")}: ${keyLabel(key)}`}
                    onClick={() => choose({ action: "remove-key", key })}
                  >
                    {t("removeKey")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            {keys.data.length === 1 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => choose({ action: "remove-key", key: keys.data[0] })}
              >
                {t("disableKey")}
              </Button>
            )}
            <Button
              type="button"
              disabled={busy}
              variant="outline"
              onClick={async () => {
                choose({ action: "add-key" })
                if (!hasKeys) await first.enable()
              }}
            >
              <Plus aria-hidden="true" />
              {labels["add-key"]}
            </Button>
            <Button
              type="button"
              disabled={busy}
              variant="ghost"
              onClick={() => choose({ action: "change-password" })}
            >
              <KeyRound aria-hidden="true" />
              {t("changePassword")}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2 border-t pt-3 text-sm">
            <span>{t("offlineTitle")}</span>
            <span>{t(offline ? "available" : "unavailableOffline")}</span>
          </div>
        </>
      )}
      <Dialog
        open={!!selection && (selection.action !== "add-key" || hasKeys || first.needsPassword)}
        onOpenChange={(open) => {
          if (!open && !busy) choose(null)
        }}
      >
        {selection && (
          <DialogContent showCloseButton={!busy}>
            <DialogHeader>
              <DialogTitle>{labels[selection.action]}</DialogTitle>
              <DialogDescription>
                {selection.action === "remove-key"
                  ? t("removeHelp", { name: keyLabel(selection.key) })
                  : t(
                      selection.action === "change-password"
                        ? "changeHelp"
                        : hasKeys
                          ? "backupKeyHelp"
                          : "addHelp",
                    )}
              </DialogDescription>
            </DialogHeader>
            <form method="post" className="space-y-4" onSubmit={submit}>
              {!hasKeys && (
                <Field>
                  <Label htmlFor="current-password">{t("currentPassword")}</Label>
                  <PasswordInput id="current-password" name="password" autoComplete="current-password" />
                </Field>
              )}
              {selection.action === "change-password" && (
                <Field>
                  <Label htmlFor="new-password">{t("newPassword")}</Label>
                  <PasswordInput
                    minLength={12}
                    id="new-password"
                    name="nextPassword"
                    autoComplete="new-password"
                    placeholder={t("passwordHint")}
                  />
                </Field>
              )}
              {hasKeys && selection.action !== "add-key" && (
                <p className="text-sm text-muted-foreground">{t("verifyKey")}</p>
              )}
              <FieldError>{first.needsPassword ? first.error : error}</FieldError>
              <DialogFooter>
                <DialogClose disabled={busy} render={<Button variant="outline" />}>
                  {t("cancel")}
                </DialogClose>
                <Button
                  disabled={busy}
                  type="submit"
                  variant={selection.action === "remove-key" ? "destructive" : "default"}
                >
                  {busy ? t("working") : labels[selection.action]}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  )
}

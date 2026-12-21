"use client"

import { useState, type FormEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Fingerprint, KeyRound, Plus, Trash2 } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { api, post, problemDetail } from "@/shared/api"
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
  FieldDescription,
  FieldError,
  Input,
  Label,
  Skeleton,
} from "@/shared/ui"
import { addKey, authenticate, type Change } from "./passkey"
import { PasswordInput } from "./password"

export { confirmDeviceChange } from "./passkey"
export { AuthForm } from "./form"

type Key = { id: string; name: string; createdAt: string }
type Selection = { action: "remove-key"; key: Key } | { action: "add-key" | "change-password" }

export function AuthSettings() {
  const t = useTranslations("auth")
  const locale = useLocale()
  const cache = useQueryClient()
  const keys = useQuery({
    queryKey: ["auth", "passkeys"],
    queryFn: () => api<Key[]>("/api/auth/passkeys"),
  })
  const [selection, setSelection] = useState<Selection | null>(null)
  const [invalidName, setInvalidName] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const hasKeys = !!keys.data?.length
  const labels: Record<Change, string> = {
    "add-key": t(hasKeys ? "backupKey" : "addKey"),
    "remove-key": t("removeKey"),
    "change-password": t("changePassword"),
  }
  function choose(next: Selection | null) {
    setError("")
    setInvalidName(false)
    setSelection(next)
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selection || busy) return
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError("")
    try {
      const { action } = selection
      const password = hasKeys ? await authenticate(action) : String(fields.get("password"))
      if (action === "add-key") await addKey(password, String(fields.get("name")).trim())
      else if (selection.action === "remove-key")
        await post("/api/auth/remove-key", { password, id: selection.key.id })
      else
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
      setBusy(false)
    }
  }
  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <h2>{t("keyTitle")}</h2>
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
          {hasKeys ? (
            <ul className="divide-y border-y">
              {keys.data.map((key) => (
                <li key={key.id} className="flex items-center gap-3 py-2">
                  <Fingerprint className="size-5 shrink-0 text-primary" aria-hidden="true" />
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <p className="font-medium">{key.name}</p>
                    <time className="text-sm text-muted-foreground" dateTime={key.createdAt}>
                      {new Date(key.createdAt).toLocaleDateString(locale, { dateStyle: "medium" })}
                    </time>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`${t("removeKey")}: ${key.name}`}
                    onClick={() => choose({ action: "remove-key", key })}
                  >
                    <Trash2 className="text-destructive" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">{t("noKeys")}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => choose({ action: "add-key" })}>
              <Plus aria-hidden="true" />
              {labels["add-key"]}
            </Button>
            <Button type="button" variant="ghost" onClick={() => choose({ action: "change-password" })}>
              <KeyRound aria-hidden="true" />
              {t("changePassword")}
            </Button>
          </div>
        </>
      )}
      <Dialog
        open={!!selection}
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
                  ? t("removeHelp", { name: selection.key.name })
                  : t(selection.action === "change-password" ? "changeHelp" : "addHelp")}
              </DialogDescription>
            </DialogHeader>
            <form method="post" className="space-y-4" onSubmit={submit}>
              {selection.action === "add-key" && (
                <Field>
                  <Label htmlFor="key-name">{t("keyName")}</Label>
                  <Input
                    required
                    pattern=".*\S.*"
                    id="key-name"
                    name="name"
                    autoComplete="off"
                    maxLength={64}
                    placeholder={t("keyExample")}
                    onChange={(event) => setInvalidName(!event.currentTarget.validity.valid)}
                    aria-invalid={invalidName}
                    aria-describedby={
                      invalidName ? "key-name-error" : hasKeys ? "backup-key-help" : undefined
                    }
                  />
                  <FieldError id="key-name-error">{invalidName && t("required")}</FieldError>
                  {hasKeys && (
                    <FieldDescription id="backup-key-help">{t("backupKeyHelp")}</FieldDescription>
                  )}
                </Field>
              )}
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
              {hasKeys && <p className="text-sm text-muted-foreground">{t("verifyKey")}</p>}
              <FieldError>{error}</FieldError>
              <DialogFooter>
                <DialogClose asChild>
                  <Button disabled={busy} type="button" variant="outline">
                    {t("cancel")}
                  </Button>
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

"use client"

import { useEffect, useState, type FormEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Copy, KeyRound } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import { authenticate } from "@/features/auth/passkey"
import { PasswordInput } from "@/features/auth/password"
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
  FieldError,
  Input,
  Label,
  Skeleton,
} from "@/shared/ui"

type Issued = { id: string; token: string }

export function GrantForm() {
  const t = useTranslations("mcp")
  const client = useQueryClient()
  const [issued, setIssued] = useState<Issued>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const keys = useQuery({
    queryKey: ["auth", "passkeys"],
    queryFn: () => api<{ id: string }[]>("/api/auth/passkeys"),
  })

  useEffect(() => {
    if (!issued) return
    const timer = window.setTimeout(() => setIssued(undefined), 60000)
    return () => window.clearTimeout(timer)
  }, [issued])

  async function grant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !keys.data) return
    const form = event.currentTarget
    setBusy(true)
    setError("")
    try {
      const password = keys.data.length
        ? await authenticate("mcp-grant")
        : String(new FormData(form).get("password") ?? "")
      form.reset()
      const result = await post<Issued>("/api/mcp", {
        action: "grant",
        password,
      })
      setIssued(result)
      void client.invalidateQueries({ queryKey: ["mcp"] })
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : ""
      const confirmationFailed =
        code === "confirmation_failed" || code === "invalid_passkey" || reason instanceof DOMException
      if (confirmationFailed) void keys.refetch()
      const message = problemDetail(reason, t(confirmationFailed ? "confirmFailed" : "grantFailed"))
      setError(message)
      toast.error(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-4 sm:p-5">
      <h2 className="font-heading text-xl font-semibold text-primary">{t("new")}</h2>
      <form className="space-y-4" onSubmit={grant}>
        {keys.isError ? (
          <FieldError>
            {t("loadError")}{" "}
            <Button type="button" variant="link" onClick={() => keys.refetch()}>
              {t("retry")}
            </Button>
          </FieldError>
        ) : keys.isPending ? (
          <Skeleton className="h-11" />
        ) : keys.data.length ? (
          <p className="text-sm text-muted-foreground">{t("passkey")}</p>
        ) : (
          <Field>
            <Label htmlFor="mcp-password">{t("password")}</Label>
            <PasswordInput id="mcp-password" name="password" autoComplete="current-password" />
          </Field>
        )}
        <FieldError>{error}</FieldError>
        <Button type="submit" className="w-full" disabled={busy || !keys.isSuccess}>
          <KeyRound aria-hidden="true" />
          {t("grant")}
        </Button>
      </form>
      <Dialog
        open={!!issued}
        onOpenChange={(open) => {
          if (!open) setIssued(undefined)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("issued")}</DialogTitle>
            <DialogDescription>{t("secret")}</DialogDescription>
          </DialogHeader>
          <Field>
            <Label htmlFor="mcp-token">
              {t("account")} · {issued?.id.slice(0, 8)}
            </Label>
            <Input
              id="mcp-token"
              autoComplete="off"
              readOnly
              value={issued?.token ?? ""}
              spellCheck={false}
              onFocus={(event) => event.currentTarget.select()}
            />
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>{t("close")}</DialogClose>
            <Button
              onClick={async () => {
                try {
                  if (!issued) return
                  await navigator.clipboard.writeText(issued.token)
                  toast.success(t("copied"))
                } catch {
                  toast.error(t("copyFailed"))
                }
              }}
            >
              <Copy aria-hidden="true" />
              {t("copy")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

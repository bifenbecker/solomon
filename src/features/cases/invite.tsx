"use client"

import { useState } from "react"
import dynamic from "next/dynamic"
import { useLocale, useTranslations } from "next-intl"
import { Check, Copy, Link2, Share2, UserPlus } from "lucide-react"
import { useMutation } from "@tanstack/react-query"
import { toast } from "sonner"
import { post } from "@/shared/api"
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldError,
  Input,
  Label,
} from "@/shared/ui"
import { parseCode } from "./invite-code"

const QR = dynamic(() => import("qrcode.react").then((mod) => mod.QRCodeSVG), { ssr: false })

export function InviteMember({ caseId }: { caseId: string }) {
  const t = useTranslations("cases")
  const locale = useLocale()
  const [role, setRole] = useState<"lawyer" | "client">("client")
  const [copied, setCopied] = useState("")
  const [open, setOpen] = useState(false)
  const [invalidCode, setInvalidCode] = useState(false)
  const invite = useMutation({
    mutationFn: () => post<{ code: string; expiresAt: string }>("/api/invites", { caseId, role }),
    gcTime: 0,
  })
  const link = invite.data ? `${location.origin}/invite#${invite.data.code}` : ""
  const revoke = useMutation({
    mutationFn: (code: string) => post("/api/invites", { caseId, code }, "DELETE"),
    gcTime: 0,
    onSuccess() {
      toast.success(t("inviteRevoked"))
      close()
    },
  })
  function close() {
    setOpen(false)
    invite.reset()
    revoke.reset()
    setInvalidCode(false)
    setCopied("")
    setRole("client")
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(value)
      toast.success(t("copied"))
    } catch {
      toast.error(t("copyError"))
    }
  }
  async function share() {
    try {
      await navigator.share({ title: t("invitation"), url: link })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) toast.error(t("shareFailed"))
    }
  }
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogTrigger asChild>
        <Button>
          <UserPlus />
          {t("invite")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("invite")}</DialogTitle>
          <DialogDescription>{t("inviteHelp")}</DialogDescription>
        </DialogHeader>
        {invite.data ? (
          <>
            <div className="flex flex-col items-center gap-2 text-center">
              <p className="font-semibold text-primary">{t(role)}</p>
              <QR
                value={link}
                marginSize={4}
                size={212}
                className="max-w-full"
                title={t("inviteLink")}
              />
              <p className="text-sm text-muted-foreground">
                {t("expires", {
                  date: new Date(invite.data.expiresAt).toLocaleString(locale, {
                    timeZone: "Europe/Kyiv",
                    dateStyle: "medium",
                    timeStyle: "short",
                  }),
                })}
              </p>
            </div>
            {(
              [
                ["code", invite.data.code],
                ["inviteLink", link],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="space-y-2">
                <label className="text-sm font-medium" htmlFor={label}>
                  {t(label)}
                </label>
                <div className="flex gap-2">
                  <Input
                    id={label}
                    className={
                      label === "code"
                        ? "text-center font-mono text-lg font-semibold tracking-wider md:text-lg"
                        : undefined
                    }
                    readOnly
                    value={value}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <Button
                    aria-label={`${t("copy")}: ${t(label)}`}
                    variant="outline"
                    size="icon"
                    onClick={() => copy(value)}
                  >
                    {copied === value ? <Check /> : <Copy />}
                  </Button>
                </div>
              </div>
            ))}
            {typeof navigator.share === "function" && (
              <Button onClick={share}>
                <Share2 />
                {t("shareInvite")}
              </Button>
            )}
          </>
        ) : (
          <>
            <fieldset className="space-y-2" disabled={invite.isPending}>
              <legend className="mb-1 text-sm font-medium">{t("role")}</legend>
              {(["client", "lawyer"] as const).map((value) => (
                <label
                  key={value}
                  className="flex cursor-pointer items-start gap-3 rounded-xl border p-4 has-checked:border-primary has-checked:bg-muted"
                >
                  <input
                    type="radio"
                    name="role"
                    className="mt-1 size-4 shrink-0 accent-primary"
                    checked={role === value}
                    onChange={() => setRole(value)}
                  />
                  <span className="font-medium text-primary">
                    {t(value)}
                    <span className="mt-1 block text-sm font-normal text-muted-foreground">
                      {t(value === "client" ? "clientHelp" : "lawyerHelp")}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
            {invite.isError && (
              <p role="alert" className="text-sm text-destructive">
                {t("actionError")}
              </p>
            )}
            <Button disabled={invite.isPending || revoke.isPending} onClick={() => invite.mutate()}>
              <Link2 />
              {invite.isPending ? t("working") : t("generate")}
            </Button>
          </>
        )}
        <details>
          <summary className="cursor-pointer py-3 text-sm font-medium">{t("revokeInvite")}</summary>
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              const code = parseCode(String(new FormData(event.currentTarget).get("code")))
              setInvalidCode(!code)
              if (code && window.confirm(t("revokeConfirm"))) revoke.mutate(code)
            }}
          >
            <Field>
              <Label htmlFor="revoke-code">{t("revokeCode")}</Label>
              <Input
                id="revoke-code"
                name="code"
                required
                maxLength={512}
                autoComplete="off"
                spellCheck={false}
                defaultValue={invite.data?.code}
                onChange={(event) => {
                  if (revoke.isError) revoke.reset()
                  setInvalidCode(!parseCode(event.currentTarget.value))
                }}
                aria-invalid={invalidCode}
                aria-describedby={invalidCode ? "revoke-error" : undefined}
              />
              <FieldError id="revoke-error">{invalidCode && t("codeFormatError")}</FieldError>
            </Field>
            {revoke.isError && (
              <p role="alert" className="text-sm text-destructive">
                {t(revoke.error.message === "invalid_invite" ? "previewError" : "actionError")}
              </p>
            )}
            <Button variant="destructive" disabled={revoke.isPending || invite.isPending}>
              {t("revokeInvite")}
            </Button>
          </form>
        </details>
      </DialogContent>
    </Dialog>
  )
}

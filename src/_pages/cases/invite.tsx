"use client"

import { useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useLocale, useTranslations } from "next-intl"
import { ArrowRight, ScanLine } from "lucide-react"
import { api, post } from "@/shared/api"
import { readSession, writeSession, type SessionState } from "@/shared/session"
import {
  Brand,
  Button,
  buttonVariants,
  Card,
  Field,
  FieldDescription,
  FieldError,
  Input,
  Label,
  Skeleton,
} from "@/shared/ui"

type Preview = { number: string; leadName: string; role: "lawyer" | "client"; expiresAt: string }
const key = "solomon-invite"
const Scanner = dynamic(() => import("@/shared/ui/qr-scanner"), { ssr: false })

function validCode(token: string) {
  return (
    token.length <= 128 && /^(?:[A-HJ-NP-Z2-9]{10}|[0-9A-F]{32})$/i.test(token.replace(/[\s-]/g, ""))
  )
}

function parseCode(value: string, scanned = false) {
  const raw = value.trim()
  const prefix = `${location.origin}/invite#`
  const token = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  if ((scanned && token === raw) || !validCode(token)) return ""
  return token
}

export function InvitePage() {
  const t = useTranslations("cases")
  const locale = useLocale()
  const router = useRouter()
  const client = useQueryClient()
  const [code, setCode] = useState<string>()
  const [scanning, setScanning] = useState(false)
  const [entryError, setEntryError] = useState<"wrongInvite" | "noCamera" | "codeFormatError">()
  const codeInput = useRef<HTMLInputElement>(null)
  const initialized = useRef(false)
  const me = useQuery({
    queryKey: ["invite", "actor"],
    queryFn: () => api<SessionState>("/api/me"),
    retry: false,
    gcTime: 0,
  })
  const preview = useMutation({
    mutationFn: (value: string) => post<Preview>("/api/invites/preview", { code: value }),
    gcTime: 0,
  })
  const { mutate: verify } = preview
  function check(value: string, scanned = false) {
    setScanning(false)
    const token = parseCode(value, scanned)
    if (!token) {
      setEntryError(scanned ? "wrongInvite" : "codeFormatError")
      if (!scanned) codeInput.current?.focus()
      return
    }
    setEntryError(undefined)
    setCode(token)
    verify(token)
  }
  const invalid =
    preview.error?.message === "invalid_invite" || preview.error?.message === "invalid_input"
  const formatError = entryError === "codeFormatError"
  const fieldError = formatError
    ? t("codeFormatError")
    : preview.isError
      ? t(invalid ? "previewError" : "loadError")
      : ""
  const accept = useMutation({
    mutationFn: () => post("/api/invites/accept", { code }),
    onSuccess() {
      writeSession(key)
      void client.invalidateQueries({ queryKey: ["members"] })
      router.replace("/cases")
    },
    gcTime: 0,
  })
  const { reset: clearPreview } = preview
  useEffect(() => {
    function openInvitation() {
      const hash = location.hash.slice(1)
      if (!hash && initialized.current) return
      initialized.current = true
      if (hash) {
        setScanning(false)
        setEntryError(undefined)
        history.replaceState(history.state, "", location.pathname)
        writeSession(key)
      }
      const initial = hash || readSession(key) || ""
      if (initial && !validCode(initial)) {
        writeSession(key)
        clearPreview()
        setCode("")
        setEntryError("wrongInvite")
        return
      }
      setCode(initial)
      if (initial) verify(initial)
    }
    openInvitation()
    window.addEventListener("hashchange", openInvitation)
    return () => window.removeEventListener("hashchange", openInvitation)
  }, [verify, clearPreview])
  useEffect(() => {
    if (invalid) writeSession(key)
    else if (code && (preview.data || preview.isError)) writeSession(key, code)
  }, [code, invalid, preview.data, preview.isError])
  function reset() {
    writeSession(key)
    preview.reset()
    accept.reset()
    setScanning(false)
    setEntryError(undefined)
    setCode("")
  }
  return (
    <main className="grid min-h-dvh place-items-center px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <Card className="w-full max-w-md space-y-5 sm:p-7">
        <Brand />
        <h1 className="font-heading text-3xl font-semibold text-primary">{t("invitation")}</h1>
        {code === undefined || preview.isPending || me.isPending ? (
          <Skeleton className="h-36" />
        ) : me.isError ? (
          <>
            <p role="alert">{t("loadError")}</p>
            <Button onClick={() => me.refetch()}>{t("retry")}</Button>
          </>
        ) : preview.data ? (
          <>
            <div className="space-y-2 rounded-xl bg-muted p-4 wrap-anywhere">
              <p className="text-lg font-semibold text-primary">№ {preview.data.number}</p>
              <p>
                {t("lead")}: {preview.data.leadName}
              </p>
              <p>
                {t("role")}: {t(preview.data.role)}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("expires", {
                  date: new Date(preview.data.expiresAt).toLocaleString(locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "Europe/Kyiv",
                  }),
                })}
              </p>
            </div>
            <p className="text-sm text-muted-foreground">{t("acceptHelp")}</p>
            <div className="grid gap-2">
              {me.data.actor ? (
                <>
                  <p className="mb-1 text-sm wrap-anywhere">
                    {t("account", { name: me.data.actor.name })}
                  </p>
                  {accept.isError && (
                    <p className="text-sm text-destructive" role="alert">
                      {t("acceptError")}
                    </p>
                  )}
                  <Button
                    disabled={accept.isPending || accept.isSuccess}
                    onClick={() => accept.mutate()}
                  >
                    {accept.isPending ? t("working") : t("accept")}
                    <ArrowRight />
                  </Button>
                </>
              ) : me.data.status === "device_required" ? (
                <a className={buttonVariants()} href="/devices">
                  {t("trustDevice")}
                </a>
              ) : (
                <>
                  <Link className={buttonVariants()} href="/register?invite=1">
                    {t("register")}
                  </Link>
                  <Link className={buttonVariants({ variant: "outline" })} href="/login?invite=1">
                    {t("login")}
                  </Link>
                </>
              )}
              <Button variant="ghost" disabled={accept.isPending} onClick={reset}>
                {t("differentCode")}
              </Button>
            </div>
          </>
        ) : (
          <form
            method="post"
            noValidate
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              check(codeInput.current?.value ?? "")
            }}
          >
            {scanning ? (
              <>
                <div className="aspect-square overflow-hidden rounded-xl bg-black">
                  <Scanner
                    onScan={(value) => check(value, true)}
                    onError={() => {
                      setScanning(false)
                      setEntryError("noCamera")
                    }}
                  />
                </div>
                <output className="text-center text-sm text-muted-foreground">{t("aimCamera")}</output>
                <Button type="button" variant="outline" onClick={() => setScanning(false)}>
                  {t("enterManually")}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (preview.isError) clearPreview()
                  setEntryError(undefined)
                  setScanning(true)
                }}
              >
                <ScanLine />
                {t("scanInvite")}
              </Button>
            )}
            {entryError && !formatError && (
              <p className="text-sm text-destructive" role="alert">
                {t(entryError)}
              </p>
            )}
            <Field className={scanning ? "hidden" : undefined}>
              <Label htmlFor="code">{t("code")}</Label>
              <Input
                ref={codeInput}
                id="code"
                name="code"
                defaultValue={code}
                required
                autoComplete="off"
                disabled={scanning}
                autoCapitalize="characters"
                placeholder="ABCDE-23456"
                spellCheck={false}
                maxLength={512}
                onChange={(event) => {
                  if (preview.isError) clearPreview()
                  if (entryError || invalid) {
                    const malformed = (formatError || invalid) && !parseCode(event.currentTarget.value)
                    setEntryError(malformed ? "codeFormatError" : undefined)
                  }
                }}
                aria-invalid={formatError || invalid}
                aria-describedby={fieldError ? "invite-hint invite-error" : "invite-hint"}
              />
              <FieldDescription id="invite-hint">{t("codeHint")}</FieldDescription>
              <FieldError id="invite-error">{fieldError}</FieldError>
            </Field>
            {!scanning && (
              <Button type="submit">
                {t("checkInvite")}
                <ArrowRight />
              </Button>
            )}
          </form>
        )}
        <Link
          className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
          href={me.data?.actor ? "/cases" : "/login"}
          onClick={reset}
        >
          {me.data?.actor ? t("back") : t("toLogin")}
        </Link>
      </Card>
    </main>
  )
}

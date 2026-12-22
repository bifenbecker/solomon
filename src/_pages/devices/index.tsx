"use client"

import { useCallback, useContext, useEffect, useState } from "react"
import { AccountName } from "@/shared/session"
import dynamic from "next/dynamic"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Copy, KeyRound, Laptop, LogOut, QrCode, ScanLine, ShieldCheck } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { QRCodeSVG } from "qrcode.react"
import { toast } from "sonner"
import { confirmDeviceChange } from "@/features/auth/passkey"
import { signOut } from "@/features/auth/logout"
import { PasswordInput } from "@/features/auth/password"
import { clearOffline } from "@/features/offline/storage"
import { api, ApiProblem, post } from "@/shared/api"
import type { DeviceInfo, DeviceState, Draft, Enrollment } from "@/shared/crypto"
import { continueTo, events } from "@/shared/access"
import { cn } from "@/shared/lib/utils"
import { MobileNavigation } from "@/widgets/shell"
import { useDeviceZone } from "../calendar/model"
import {
  Badge,
  Brand,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  Input,
  Label,
} from "@/shared/ui"

const Scanner = dynamic(() => import("@/shared/ui/qr-scanner"), { ssr: false })
const recoveryFormat = /^[a-f0-9]{8}(?:-[a-f0-9]{8}){4}$/i
const pairingFormat =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:(?::(?:[a-f0-9]{40}|[a-f0-9]{64})){2})?$/i
type Confirmation =
  | { kind: "remove"; device: DeviceInfo }
  | { kind: "recoverAndRevoke"; device: DeviceInfo }
  | { kind: "approve"; device: Enrollment }
  | { kind: "reset" | "replace" }
type Step = "start" | "code" | "pair" | "recover" | "scan"

function newRecoveryCode() {
  return Array.from({ length: 5 }, () => crypto.randomUUID().slice(0, 8)).join("-")
}

function deviceName(fallback: string) {
  const ua = navigator.userAgent
  const browser = /Edg/.test(ua)
    ? "Edge"
    : /Firefox|FxiOS/.test(ua)
      ? "Firefox"
      : /Chrome|CriOS/.test(ua)
        ? "Chrome"
        : /Safari/.test(ua)
          ? "Safari"
          : fallback
  const platform = ua.match(/iPhone|iPad|Android|Windows|Macintosh/)?.[0] ?? ua.match(/Linux/)?.[0]
  return platform ? `${browser} · ${platform}` : browser
}

function Fingerprints({ device }: { device: Pick<DeviceInfo, "fingerprint" | "signingFingerprint"> }) {
  const t = useTranslations("devices")
  return (
    <dl className="space-y-2 text-sm text-muted-foreground">
      {(["fingerprint", "signingFingerprint"] as const).map((field) => (
        <div key={field}>
          <dt>{t(field)}</dt>
          <dd className="select-all font-mono text-xs leading-5 text-foreground wrap-anywhere">
            {device[field].match(/.{1,8}/g)?.join(" ")}
          </dd>
        </div>
      ))}
    </dl>
  )
}

type Props = { initial: DeviceState; name: string; lawyer: boolean }

function enterWorkspace() {
  continueTo("/")
  location.replace("/")
}

export function DevicesPage({ userId, lawyer }: { lawyer: boolean; userId: string }) {
  const name = useContext(AccountName)
  const t = useTranslations("common")
  const devices = useQuery({
    queryKey: ["devices", userId],
    queryFn: ({ signal }) => api<DeviceState>("/api/devices", { signal }),
    refetchOnWindowFocus: false,
  })
  if (!devices.data || devices.data.userId !== userId)
    return devices.isPending ? (
      <output>{t("loading")}</output>
    ) : (
      <Button onClick={() => location.reload()}>{t("retry")}</Button>
    )
  return <DeviceSession name={name} lawyer={lawyer} initial={devices.data} />
}

function DeviceSession(props: Props) {
  const t = useTranslations("devices")
  const cache = useQueryClient()
  const [expired, setExpired] = useState(false)
  const { enrollment } = props.initial
  const deviceId = enrollment.status === "trusted" ? enrollment.id : null

  useEffect(() => {
    const expire = () => setExpired(true)
    window.addEventListener("solomon:expired", expire)
    return () => window.removeEventListener("solomon:expired", expire)
  }, [])

  useEffect(() => {
    if (!expired) return
    let active = true
    function login() {
      if (!active) return
      if (navigator.onLine) location.replace("/login")
      else window.addEventListener("online", login, { once: true })
    }
    cache.clear()
    if (deviceId) void clearOffline(deviceId).then(login, login)
    else login()
    return () => {
      active = false
      window.removeEventListener("online", login)
    }
  }, [cache, deviceId, expired])

  if (expired)
    return (
      <main className="mx-auto max-w-xl px-4 py-6 sm:py-12">
        <output>{t("sessionExpired")}</output>
      </main>
    )
  return <DeviceFlow {...props} />
}

function DeviceFlow({ initial, name, lawyer }: Props) {
  const t = useTranslations("devices")
  const common = useTranslations("common")
  const locale = useLocale()
  const cache = useQueryClient()
  const [busy, setBusy] = useState(false)
  const refreshable = initial.enrollment.status !== "initial" && !busy
  const {
    data: state,
    refetch,
    isError,
    isPaused,
  } = useQuery({
    queryKey: ["devices", initial.userId],
    queryFn: async ({ signal }) => {
      const next = await api<DeviceState>("/api/devices", { signal })
      if (next.userId !== initial.userId) {
        window.dispatchEvent(new CustomEvent("solomon:expired"))
        throw new Error("session_changed")
      }
      return next
    },
    initialData: initial,
    staleTime: 5000,
    refetchOnMount: false,
    refetchOnWindowFocus: refreshable,
    refetchOnReconnect: refreshable,
  })
  const [step, setStep] = useState<Step>("start")
  const [error, setError] = useState("")
  const [draft, setDraft] = useState<Draft>()
  const [code, setCode] = useState("")
  const [loadFailed, setLoadFailed] = useState(false)
  const [revokeId, setRevokeId] = useState("")
  const [saved, setSaved] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [pairCode, setPairCode] = useState("")
  const [edited, setEdited] = useState(false)
  const recoveryValid = recoveryFormat.test(code.trim())
  const pairValid = pairingFormat.test(pairCode.trim())
  const [confirmation, setConfirmation] = useState<Confirmation>()
  const [missing, setMissing] = useState(false)
  const { enrollment, reset } = state
  const trusted = enrollment.status === "trusted" && !missing
  const cooldown =
    enrollment.status === "trusted" && enrollment.removal === "cooldown" && state.devices.length > 1
      ? state.devices.find((device) => device.id === enrollment.id)?.approvedAt
      : undefined
  useEffect(() => {
    if (!trusted) return
    const source = events()
    source.onopen = () => void refetch()
    source.onmessage = ({ data }) => {
      if (JSON.parse(data).includes("devices")) void refetch()
    }
    source.addEventListener("expired", () => window.dispatchEvent(new CustomEvent("solomon:expired")))
    source.onerror = () => {
      if (source.readyState === source.CLOSED && navigator.onLine) void refetch()
    }
    return () => source.close()
  }, [trusted, refetch])
  useEffect(() => {
    const at = reset.status === "waiting" ? Date.parse(reset.at) : Infinity
    const until = cooldown ? Date.parse(cooldown) + 86_400_000 : Infinity
    const deadline = Math.min(at, until)
    if (!Number.isFinite(deadline)) return
    const timer = window.setTimeout(() => void refetch(), Math.max(1000, deadline - Date.now() + 500))
    return () => window.clearTimeout(timer)
  }, [cooldown, reset, refetch])
  const first = enrollment.status === "initial"
  const strict = state.recoveryMode === "strict"
  const recoveryCode = strict ? null : code
  const [title, help] = trusted
    ? ["title", "manageHelp"]
    : !first
      ? ["connect", "setupHelp"]
      : strict
        ? ["strictFirst", "strictHelp"]
        : ["first", "firstHelp"]
  const full = state.devices.length >= 3
  const replacement = full ? state.devices.find((device) => device.id === revokeId) : undefined
  const prepareCode = useCallback((element: HTMLOutputElement | null) => {
    if (!element) return
    try {
      setCode(newRecoveryCode())
    } catch {
      setLoadFailed(true)
    }
  }, [])
  const timeZone = useDeviceZone()
  const formatDate = (date: string) =>
    timeZone
      ? new Date(date).toLocaleString(locale, {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone,
        })
      : "…"

  function back() {
    setStep("start")
    setError("")
    setCode("")
    setRevokeId("")
    setPairCode("")
    setEdited(false)
    setSaved(false)
    setDraft(undefined)
    setScanning(false)
    setConfirmation(undefined)
  }

  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      await task()
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : ""
      if (message === "missingVault") setMissing(true)
      const allowed = [
        "expired",
        "badCode",
        "waiting",
        "limit",
        "missingVault",
        "reauth",
        "rate_limit",
        "resetDenied",
        "invalidKey",
        "tooEarly",
        "invalid_passkey",
        "invalidProof",
        "rotateNeeded",
        "identityRequired",
        "badPair",
        "device_required",
      ]
      const detail =
        message === "limit" && strict
          ? t("strictLimit")
          : reason instanceof ApiProblem && reason.detail
            ? reason.detail
            : t(allowed.includes(message) ? message : "failed")
      setError(detail)
      toast.error(detail, { id: "device-action" })
    } finally {
      setBusy(false)
    }
  }

  function setup(mode: "first" | "pair" | "code" | "recover") {
    void run(async () => {
      const crypto = await import("@/shared/crypto")
      const pending = await crypto.begin(initial.userId, deviceName(t("defaultLabel")))
      if (mode === "first") {
        await crypto.initialize(pending, recoveryCode)
        enterWorkspace()
        return
      }
      setDraft(pending)
      if (mode === "code" && strict) {
        setConfirmation({ kind: "replace" })
        return
      }
      setCode(mode === "code" ? newRecoveryCode() : "")
      setStep(mode)
    })
  }

  function lookup(value: string) {
    setScanning(false)
    void run(async () => {
      const parts = value.trim().split(":")
      const [id, fingerprint, signingFingerprint] = parts
      const { z } = await import("@/shared/validation")
      if (!z.uuid().safeParse(id).success || (parts.length !== 1 && parts.length !== 3))
        throw new Error("badPair")
      const device = await post<Enrollment>("/api/devices", { action: "pending", id })
      if (
        device.userId !== initial.userId ||
        device.id !== id ||
        (parts.length === 3 &&
          (device.fingerprint !== fingerprint || device.signingFingerprint !== signingFingerprint))
      ) {
        throw new Error("badPair")
      }
      setConfirmation({ kind: "approve", device })
    })
  }

  async function confirm(action: Confirmation, credential: string) {
    const password = state.confirmation === "passkey" ? await confirmDeviceChange() : credential
    if (!password) throw new Error("reauth")
    if (action.kind === "approve")
      await (await import("@/shared/crypto")).approve(action.device, password)
    else if (action.kind === "recoverAndRevoke") {
      if (!draft || replacement?.id !== action.device.id) throw new Error("expired")
      await (await import("@/shared/crypto")).recover(draft, code, { id: action.device.id, password })
      enterWorkspace()
      return
    } else if (action.kind === "replace") {
      if (!draft || (!strict && !saved)) throw new Error("expired")
      await (await import("@/shared/crypto")).initialize(draft, recoveryCode, password)
      enterWorkspace()
      return
    } else
      await post("/api/devices", {
        action: action.kind,
        id: action.kind === "remove" ? action.device.id : undefined,
        password,
      })
    back()
    toast.success(t(`${action.kind}Done`))
    await refetch()
  }

  const content = (
    <main
      className={cn(
        "mx-auto flex min-h-dvh max-w-xl flex-col gap-5 px-4 py-6 sm:py-12",
        trusted && "max-md:min-h-full",
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <Brand />
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() =>
            run(async () => {
              if (!window.confirm(common("logoutConfirm"))) return
              await signOut(cache)
            })
          }
        >
          <LogOut aria-hidden="true" />
          {t("exit")}
        </Button>
      </header>
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground wrap-anywhere">{name}</p>
        <h1 className="font-heading text-3xl font-semibold text-primary">{t(title)}</h1>
        <p className="text-muted-foreground">{t(help)}</p>
      </div>
      {(isPaused || isError) && (
        <output className="text-sm text-warning">{common(isPaused ? "offline" : "reconnecting")}</output>
      )}
      {reset.status !== "none" && (
        <Card className="space-y-3 border-warning">
          <p role="alert" className="text-warning">
            {t("scheduled", { date: formatDate(reset.at) })}
          </p>
          {trusted && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await post("/api/devices", { action: "cancel" })
                  await refetch()
                })
              }
            >
              {t("cancelReset")}
            </Button>
          )}
          {!trusted && reset.status === "waiting" && (
            <Button variant="outline" disabled={busy} onClick={() => refetch()}>
              {t("refresh")}
            </Button>
          )}
        </Card>
      )}
      <Card className="space-y-4 sm:p-6">
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          {step === "start" && trusted && (
            <>
              <div className="flex items-center gap-2">
                <ShieldCheck className="text-success" aria-hidden="true" />
                <h2>{t("count", { count: state.devices.length })}</h2>
              </div>
              <ul className="divide-y border-y">
                {state.devices.map((device) => (
                  <li key={device.id} className="space-y-2 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Laptop aria-hidden="true" className="size-5 text-primary" />
                      <strong className="wrap-anywhere">{device.label}</strong>
                      {device.id === enrollment.id && <Badge variant="success">{t("current")}</Badge>}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {t("last", { date: formatDate(device.lastSeenAt) })}
                    </p>
                    <details>
                      <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-primary">
                        {t("keys")}
                      </summary>
                      <Fingerprints device={device} />
                    </details>
                    {device.id !== enrollment.id && (
                      <Button
                        variant="outline"
                        className="text-destructive"
                        disabled={enrollment.removal === "cooldown"}
                        onClick={() => setConfirmation({ kind: "remove", device })}
                      >
                        {t("remove")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {cooldown && <p className="text-sm text-muted-foreground">{t("tooEarly")}</p>}
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() =>
                    run(async () => {
                      await (await import("@/shared/crypto")).checkVault(enrollment.id)
                      enterWorkspace()
                    })
                  }
                >
                  {t("continue")}
                  <ArrowRight aria-hidden="true" />
                </Button>
                {!full && (
                  <Button variant="outline" onClick={() => setStep("scan")}>
                    <ScanLine aria-hidden="true" />
                    {t("add")}
                  </Button>
                )}
              </div>
            </>
          )}
          {step === "start" && !trusted && !first && (
            <>
              {missing && <p className="text-warning">{t("missingVault")}</p>}
              <p className="text-sm">{t("privateWindow")}</p>
              <div className="flex flex-col gap-3">
                {full ? (
                  <p>{t(strict ? "strictLimit" : "limit")}</p>
                ) : (
                  <Button onClick={() => setup("pair")}>
                    <QrCode aria-hidden="true" />
                    {t("byQR")}
                  </Button>
                )}
                {!strict && (
                  <Button variant="outline" onClick={() => setup("recover")}>
                    <KeyRound aria-hidden="true" />
                    {t("byCode")}
                  </Button>
                )}
              </div>
              {reset.status === "ready" && (
                <Button variant="destructive" onClick={() => setup("code")}>
                  {t("replace")}
                </Button>
              )}
              {reset.status === "none" && (
                <Button variant="link" onClick={() => setConfirmation({ kind: "reset" })}>
                  {t(strict ? "strictLost" : "lost")}
                </Button>
              )}
            </>
          )}
          {first &&
            !strict &&
            !code &&
            (loadFailed ? (
              <>
                <FieldError>{common("error")}</FieldError>
                <Button onClick={() => location.reload()}>{common("retry")}</Button>
              </>
            ) : (
              <output ref={prepareCode}>{t("working")}</output>
            ))}
          {((first && (code || strict)) || (step === "code" && draft)) && (
            <>
              {!strict && (
                <>
                  <h2 className="font-heading text-xl font-semibold text-primary">{t("code")}</h2>
                  <code
                    className="block rounded-lg bg-muted p-4 text-lg tracking-wide wrap-anywhere select-all"
                    dir="ltr"
                  >
                    {code}
                  </code>
                  <Button
                    type="button"
                    className="w-full"
                    variant="outline"
                    disabled={!code}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(code)
                        toast.success(t("copied"))
                      } catch {
                        toast.error(t("copyFailed"))
                      }
                    }}
                  >
                    <Copy aria-hidden="true" />
                    {t("copy")}
                  </Button>
                  <p>{t("codeHelp")}</p>
                </>
              )}
              <p className="text-sm text-muted-foreground">{t("privateWindow")}</p>
              {!strict && (
                <Label className="min-h-11 cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    className="size-5 shrink-0 accent-primary"
                    checked={saved}
                    onChange={(event) => setSaved(event.target.checked)}
                  />
                  {t("saved")}
                </Label>
              )}
              <Button
                className="w-full"
                disabled={!strict && (!saved || !code)}
                onClick={() => (first ? setup("first") : setConfirmation({ kind: "replace" }))}
              >
                {t(busy ? "working" : first ? "finishFirst" : "finish")}
              </Button>
            </>
          )}
          {step === "recover" && draft && (
            <>
              <Field>
                <Label htmlFor="recovery-code">{t("code")}</Label>
                <Input
                  id="recovery-code"
                  type="password"
                  required
                  autoComplete="off"
                  maxLength={64}
                  value={code}
                  aria-invalid={edited && !recoveryValid}
                  aria-describedby={edited && !recoveryValid ? "recovery-error" : undefined}
                  onChange={(event) => {
                    setEdited(true)
                    setError("")
                    setCode(event.target.value)
                  }}
                />
                <FieldError id="recovery-error">
                  {edited && !recoveryValid && t("recoveryFormat")}
                </FieldError>
              </Field>
              {full && (
                <fieldset className="min-w-0 space-y-3">
                  <legend>{t("chooseDevice")}</legend>
                  {state.devices.map((device) => (
                    <Label key={device.id} className="min-h-11 cursor-pointer">
                      <input
                        type="radio"
                        name="revoke-device"
                        required
                        className="size-5 shrink-0 accent-primary"
                        checked={revokeId === device.id}
                        onChange={() => setRevokeId(device.id)}
                      />
                      <span className="wrap-anywhere">
                        {device.label} · <code>{device.signingFingerprint.slice(0, 8)}</code>
                        <span className="block text-sm text-muted-foreground">
                          {t("last", { date: formatDate(device.lastSeenAt) })}
                        </span>
                      </span>
                    </Label>
                  ))}
                </fieldset>
              )}
              <Button
                disabled={!recoveryValid || (full && !replacement)}
                onClick={() => {
                  if (replacement) {
                    setConfirmation({ kind: "recoverAndRevoke", device: replacement })
                    return
                  }
                  void run(async () => {
                    await (await import("@/shared/crypto")).recover(draft, code)
                    enterWorkspace()
                  })
                }}
              >
                {t("recover")}
              </Button>
            </>
          )}
          {step === "pair" && draft && (
            <>
              <p>{t("pairHelp")}</p>
              <QRCodeSVG
                className="mx-auto max-w-full"
                size={216}
                marginSize={4}
                title={t("byQR")}
                value={[draft.device.id, draft.device.fingerprint, draft.device.signingFingerprint].join(
                  ":",
                )}
              />
              <p className="text-sm">{t("manual")}</p>
              <code className="block select-all rounded-lg bg-muted p-3 break-all">
                {draft.device.id}
              </code>
              <Fingerprints device={draft.device} />
              <Button
                className="w-full"
                onClick={() =>
                  run(async () => {
                    await (await import("@/shared/crypto")).pair(draft, strict)
                    enterWorkspace()
                  })
                }
              >
                {t("check")}
              </Button>
            </>
          )}
          {step === "scan" && (
            <>
              <p>{t("scanHelp")}</p>
              {scanning ? (
                <Scanner
                  onScan={lookup}
                  onError={() => {
                    setScanning(false)
                    setError(t("camera"))
                  }}
                />
              ) : (
                <Button
                  variant="outline"
                  onClick={() => {
                    setError("")
                    setScanning(true)
                  }}
                >
                  <ScanLine aria-hidden="true" />
                  {t("scan")}
                </Button>
              )}
              <Field>
                <Label htmlFor="pair-code">{t("manual")}</Label>
                <Input
                  id="pair-code"
                  required
                  autoComplete="off"
                  value={pairCode}
                  maxLength={180}
                  aria-invalid={edited && !pairValid}
                  aria-describedby={edited && !pairValid ? "pair-error" : undefined}
                  onChange={(event) => {
                    setEdited(true)
                    setError("")
                    setPairCode(event.target.value)
                  }}
                />
                <FieldError id="pair-error">{edited && !pairValid && t("pairFormat")}</FieldError>
              </Field>
              <Button disabled={!pairValid} onClick={() => lookup(pairCode)}>
                {t("lookup")}
              </Button>
            </>
          )}
          {!first && step !== "start" && (
            <Button variant="ghost" onClick={back}>
              {t("back")}
            </Button>
          )}
        </fieldset>
        {!confirmation && error && <FieldError>{error}</FieldError>}
        {busy && !confirmation && <output>{t("working")}</output>}
      </Card>
      <Dialog
        open={!!confirmation}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setConfirmation(undefined)
            setError("")
          }
        }}
      >
        {confirmation && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t(confirmation.kind)}</DialogTitle>
              <DialogDescription>
                {t(
                  strict && confirmation.kind === "replace"
                    ? "strictReplaceHelp"
                    : `${confirmation.kind}Help`,
                )}
              </DialogDescription>
            </DialogHeader>
            {"device" in confirmation && (
              <div className="space-y-3">
                <strong className="wrap-anywhere">{confirmation.device.label}</strong>
                <Fingerprints device={confirmation.device} />
              </div>
            )}
            <form
              method="post"
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault()
                const password = String(new FormData(event.currentTarget).get("password") ?? "")
                void run(() => confirm(confirmation, password))
              }}
            >
              {confirmation.kind === "approve" && (
                <Label className="min-h-11">
                  <input type="checkbox" className="size-5 shrink-0 accent-primary" required />
                  {t("matched")}
                </Label>
              )}
              {state.confirmation === "passkey" ? (
                <p>{t("passkey")}</p>
              ) : (
                <Field>
                  <Label htmlFor="confirm-password">{t("password")}</Label>
                  <PasswordInput id="confirm-password" name="password" autoComplete="current-password" />
                </Field>
              )}
              {error && <FieldError>{error}</FieldError>}
              <DialogFooter>
                <Button
                  type="button"
                  disabled={busy}
                  variant="outline"
                  onClick={() => {
                    setConfirmation(undefined)
                    setError("")
                  }}
                >
                  {t("back")}
                </Button>
                <Button
                  type="submit"
                  disabled={busy}
                  variant={confirmation.kind === "approve" ? "default" : "destructive"}
                >
                  {busy ? t("working") : t(confirmation.kind)}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </main>
  )
  if (!trusted) return content
  return (
    <div data-workspace>
      <div data-workspace-scroll>{content}</div>
      <MobileNavigation lawyer={lawyer} />
    </div>
  )
}

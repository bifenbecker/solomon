"use client"

import { useEffect, useId } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { BellOff, BellRing } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { api, problemDetail } from "@/shared/api"
import { registerWorker } from "@/features/offline/installer"
import { browserLocale } from "@/shared/locale"
import { useActor } from "@/shared/session"
import { Button, Card, Skeleton } from "@/shared/ui"
import { Switch } from "@/shared/ui/switch"

const path = "/api/notifications/push"
type Settings = {
  publicKey: string | null
  endpoint: string | null
  locale: string | null
  timeZone: string | null
  quietStart: number
  quietEnd: number
}
type DeviceIssue = "ios" | "unsupported" | "denied" | "noWorker" | "pushService" | "pushBlocked"
type Device =
  | { status: DeviceIssue }
  | { status: "ready"; registration: ServiceWorkerRegistration; subscription: PushSubscription | null }
type PushState = Settings & {
  status: DeviceIssue | "unconfigured" | "on" | "off" | "reconnectPush" | "pushStale"
  registration?: ServiceWorkerRegistration
}

async function bounded<T>(operation: Promise<T>, ms = 10000): Promise<T> {
  let timer: number | undefined
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error("pushService")), ms)
      }),
    ])
  } finally {
    window.clearTimeout(timer)
  }
}

function devicePreferences() {
  return { locale: browserLocale(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
}

function saveSubscription(
  subscription: PushSubscription,
  preferences: ReturnType<typeof devicePreferences>,
  previousEndpoint?: string,
) {
  return api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...subscription.toJSON(), ...preferences, previousEndpoint }),
    signal: AbortSignal.timeout(10000),
  })
}

function applicationKey(value: string) {
  const key = atob(value.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(key, (c) => c.charCodeAt(0))
}

function keyChanged(subscription: PushSubscription, publicKey: string) {
  const raw = subscription.options.applicationServerKey
  if (!raw) return false
  const key = new Uint8Array(raw)
  const expected = applicationKey(publicKey)
  return key.length !== expected.length || expected.some((byte, i) => byte !== key[i])
}

function pushFailure(error: unknown) {
  if (Notification.permission === "denied") return "denied"
  if (Notification.permission === "default") return "permission"
  if (
    error instanceof Error &&
    (error.name === "NotAllowedError" || /permission denied/i.test(error.message))
  )
    return "pushBlocked"
  return "pushService"
}

async function device(): Promise<Device> {
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  const install =
    ios &&
    !window.matchMedia("(display-mode: standalone)").matches &&
    !("standalone" in navigator && navigator.standalone)
  if (install) return { status: "ios" }
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window))
    return { status: "unsupported" }
  if (Notification.permission === "denied") return { status: "denied" }
  const registration = await bounded(registerWorker()).catch(() => null)
  if (!registration?.active || !registration.pushManager) return { status: "noWorker" }
  try {
    const subscription =
      Notification.permission === "granted"
        ? await bounded(registration.pushManager.getSubscription())
        : null
    return { status: "ready", registration, subscription }
  } catch (error) {
    const reason = pushFailure(error)
    if (reason === "permission") return { status: "ready", registration, subscription: null }
    return { status: reason }
  }
}

async function status(): Promise<PushState> {
  const [settings, local] = await Promise.all([
    api<Settings>(path, { signal: AbortSignal.timeout(10000) }),
    device(),
  ])
  if (local.status !== "ready") return { ...settings, status: local.status }
  if (!settings.publicKey) return { ...settings, status: "unconfigured" }
  const { registration, subscription } = local
  if (!settings.endpoint) return { ...settings, registration, status: "off" }
  if (!subscription || keyChanged(subscription, settings.publicKey))
    return { ...settings, registration, status: "reconnectPush" }
  const preferences = devicePreferences()
  if (
    settings.locale !== preferences.locale ||
    settings.timeZone !== preferences.timeZone ||
    settings.endpoint !== subscription.endpoint
  ) {
    try {
      await saveSubscription(subscription, preferences, settings.endpoint)
    } catch {
      return { ...settings, registration, status: "pushStale" }
    }
  }
  return { ...settings, registration, endpoint: subscription.endpoint, ...preferences, status: "on" }
}

async function connect(settings: PushState, confirmReplacement: () => boolean) {
  const { registration, publicKey } = settings
  if (!registration?.active) throw new Error("noWorker")
  if (!publicKey) throw new Error("unconfigured")
  const manager = registration.pushManager
  const options = { applicationServerKey: applicationKey(publicKey), userVisibleOnly: true }
  const subscribe = () =>
    bounded(manager.subscribe(options), Notification.permission === "default" ? 30000 : 15000)
  try {
    try {
      return await subscribe()
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "InvalidStateError")) throw error
    }
    return await serialized(async () => {
      const existing = await bounded(manager.getSubscription())
      if (!existing) return subscribe()
      if (!keyChanged(existing, publicKey)) return existing
      if (existing.endpoint !== settings.endpoint && !confirmReplacement()) return null
      if (!(await bounded(existing.unsubscribe()))) throw new Error("pushService")
      return subscribe()
    })
  } catch (error) {
    throw new Error(pushFailure(error))
  }
}

let pending = Promise.resolve()
function serialized<T>(work: () => Promise<T>) {
  if (navigator.locks)
    return navigator.locks.request("solomon:push-sync", { signal: AbortSignal.timeout(10000) }, work)
  const result = pending.then(work)
  pending = result.then(
    () => {},
    () => {},
  )
  return result
}

const hour = (value: number) => `${String(value).padStart(2, "0")}:00`

function usePushStatus(background = false) {
  const locale = useLocale()
  const actor = useActor()
  const queryKey = ["push", actor.id, actor.deviceId, locale]
  const push = useQuery({
    queryKey,
    gcTime: 0,
    queryFn: () => serialized(status),
    enabled: () =>
      !background || (typeof Notification !== "undefined" && Notification.permission === "granted"),
    refetchOnWindowFocus: "always",
  })
  return { push, queryKey, locale }
}

export function PushSync() {
  const { push } = usePushStatus(true)
  const { data, refetch } = push
  const timeZone = data?.timeZone
  useEffect(() => {
    if (!timeZone) return
    const refresh = () => {
      if (timeZone !== devicePreferences().timeZone) void refetch({ cancelRefetch: false })
    }
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [timeZone, refetch])
  return null
}

export function PushSettings() {
  const t = useTranslations("calendar")
  const description = useId()
  const cache = useQueryClient()
  const { push, queryKey, locale } = usePushStatus()
  const change = useMutation({
    networkMode: "always",
    mutationFn: async (action: "disable" | Promise<PushSubscription | null>): Promise<PushState> => {
      const settings = push.data
      if (!settings) throw new Error("unavailable")
      if (action === "disable") {
        return serialized(async (): Promise<PushState> => {
          await api(path, { method: "DELETE", signal: AbortSignal.timeout(10000) })
          return {
            ...settings,
            endpoint: null,
            locale: null,
            timeZone: null,
            status: settings.registration ? "off" : settings.status,
          }
        })
      }
      const subscription = await action
      if (!subscription) return settings
      return serialized(async (): Promise<PushState> => {
        const preferences = devicePreferences()
        await saveSubscription(subscription, preferences)
        return { ...settings, endpoint: subscription.endpoint, ...preferences, status: "on" }
      })
    },
    onSuccess: async (next, action) => {
      await cache.cancelQueries({ queryKey })
      cache.setQueryData(queryKey, next)
      if (next.status === "on" && (next.locale !== locale || next.locale !== browserLocale()))
        await cache.invalidateQueries({ queryKey: queryKey.slice(0, -1) })
      if (action === "disable" && !next.registration) void push.refetch()
      if (action === "disable" || next.status === "on")
        toast.success(t(action === "disable" ? "pushDisabled" : "pushEnabled"))
    },
    onError: (error) => {
      if (error.message === "denied") {
        cache.setQueryData<PushState>(queryKey, (current) =>
          current ? { ...current, status: "denied", registration: undefined } : current,
        )
      }
      if (error.message !== "permission" && error.message !== "pushService") void push.refetch()
    },
  })
  const state = push.data
  if (push.isPending)
    return (
      <Card className="space-y-4">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
      </Card>
    )
  if (!state)
    return (
      <Card className="space-y-3">
        <h2>{t("push")}</h2>
        <p role="alert">{t("loadError")}</p>
        <Button variant="outline" onClick={() => push.refetch()}>
          {t("retryPush")}
        </Button>
      </Card>
    )
  const problem = state.status === "on" || state.status === "off" ? null : state.status
  const subscribed = !!state.endpoint
  const enable = () => change.mutate(connect(state, () => window.confirm(t("replacePush"))))
  const reason = change.error?.message
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl">
          {subscribed ? (
            <BellRing className="size-5 shrink-0 text-success" aria-hidden="true" />
          ) : (
            <BellOff className="size-5 shrink-0" aria-hidden="true" />
          )}
          {t("push")}
        </h2>
        <Switch
          checked={subscribed}
          aria-label={t("push")}
          aria-describedby={description}
          aria-busy={change.isPending}
          disabled={change.isPending || (!subscribed && !!problem)}
          onClick={() => (subscribed ? change.mutate("disable") : enable())}
        />
      </div>
      <div id={description} className="space-y-2 text-sm">
        {change.isPending ? (
          <output className="block">
            {t(subscribed && change.variables === "disable" ? "pushDisabling" : "pushConnecting")}
          </output>
        ) : change.isError && reason !== "denied" && reason !== problem ? (
          <p role="alert" className="font-medium text-destructive">
            {problemDetail(
              change.error,
              t(
                reason === "permission" ||
                  reason === "pushService" ||
                  reason === "pushBlocked" ||
                  reason === "noWorker"
                  ? reason
                  : "pushError",
              ),
            )}
          </p>
        ) : (
          problem && <output className="block font-medium text-warning">{t(problem)}</output>
        )}
        <p className="text-muted-foreground">{t("pushHelp")}</p>
      </div>
      {state.quietStart !== state.quietEnd && (
        <p className="text-sm text-muted-foreground">
          {t("quiet", { start: hour(state.quietStart), end: hour(state.quietEnd) })}
        </p>
      )}
      {push.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("loadError")}
        </p>
      )}
      {problem === "reconnectPush" && (
        <Button variant="outline" disabled={change.isPending} onClick={enable}>
          {t("enablePush")}
        </Button>
      )}
      {(problem === "noWorker" ||
        problem === "pushService" ||
        problem === "pushBlocked" ||
        problem === "denied" ||
        problem === "pushStale" ||
        push.isError) && (
        <Button
          variant="ghost"
          disabled={change.isPending || push.isFetching}
          onClick={() => {
            change.reset()
            void push.refetch()
          }}
        >
          {t("retry")}
        </Button>
      )}
    </Card>
  )
}

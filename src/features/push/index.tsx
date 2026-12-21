"use client"

import { useId } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { BellOff, BellRing } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { api, post, problemDetail } from "@/shared/api"
import { browserLocale } from "@/shared/locale"
import { useActor } from "@/shared/session"
import { Button, Card, Skeleton } from "@/shared/ui"
import { Switch } from "@/shared/ui/switch"

const path = "/api/notifications/push"
type Settings = {
  publicKey: string | null
  endpoint: string | null
  locale: string | null
  quietStart: number
  quietEnd: number
}
type DeviceIssue = "ios" | "unsupported" | "denied" | "noWorker"
type Device =
  | { status: DeviceIssue }
  | { status: "ready"; registration: ServiceWorkerRegistration; subscription: PushSubscription | null }
type PushState = Settings & {
  status: DeviceIssue | "unconfigured" | "on" | "off" | "reconnectPush" | "pushStale"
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
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration?.pushManager) return { status: "noWorker" }
    const subscription =
      Notification.permission === "granted" ? await registration.pushManager.getSubscription() : null
    return { status: "ready", registration, subscription }
  } catch {
    return { status: "noWorker" }
  }
}

async function status(): Promise<PushState> {
  const [settings, local] = await Promise.all([api<Settings>(path), device()])
  if (local.status !== "ready") return { ...settings, status: local.status }
  if (!settings.publicKey) return { ...settings, status: "unconfigured" }
  if (!settings.endpoint) return { ...settings, status: "off" }
  const { subscription } = local
  if (!subscription || keyChanged(subscription, settings.publicKey))
    return { ...settings, status: "reconnectPush" }
  const locale = browserLocale()
  if (settings.locale !== locale || settings.endpoint !== subscription.endpoint) {
    try {
      await post(path, { ...subscription.toJSON(), locale, previousEndpoint: settings.endpoint })
    } catch {
      return { ...settings, status: "pushStale" }
    }
  }
  return { ...settings, endpoint: subscription.endpoint, locale, status: "on" }
}

let pending = Promise.resolve()
function syncStatus() {
  if (navigator.locks) return navigator.locks.request("solomon:push-sync", status)
  const result = pending.then(status)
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
    queryFn: syncStatus,
    enabled: () =>
      !background || (typeof Notification !== "undefined" && Notification.permission === "granted"),
    notifyOnChangeProps: background ? [] : undefined,
    refetchOnWindowFocus: (query) =>
      typeof Notification !== "undefined" &&
      (query.state.data?.status === "denied") !== (Notification.permission === "denied")
        ? "always"
        : true,
  })
  return { push, queryKey, locale }
}

export function PushSync() {
  usePushStatus(true)
  return null
}

export function PushSettings() {
  const t = useTranslations("calendar")
  const description = useId()
  const cache = useQueryClient()
  const { push, queryKey, locale } = usePushStatus()
  const change = useMutation({
    networkMode: "always",
    mutationFn: async (action: "disable" | Promise<NotificationPermission>): Promise<PushState> => {
      const settings = push.data
      if (!settings) throw new Error("unavailable")
      if (action === "disable") {
        const [local] = await Promise.all([device(), api(path, { method: "DELETE" })])
        if (local.status === "ready" && local.subscription?.endpoint === settings.endpoint)
          await local.subscription.unsubscribe()
        return {
          ...settings,
          endpoint: null,
          locale: null,
          status: local.status !== "ready" ? local.status : settings.publicKey ? "off" : "unconfigured",
        }
      }
      const permission = await action
      if (permission === "denied") return { ...settings, status: "denied" }
      if (permission !== "granted") throw new Error("permission")
      const local = await device()
      if (!settings.publicKey || local.status !== "ready") throw new Error("unavailable")
      let existing = local.subscription
      if (existing && keyChanged(existing, settings.publicKey)) {
        if (existing.endpoint !== settings.endpoint && !window.confirm(t("replacePush"))) return settings
        await existing.unsubscribe()
        existing = null
      }
      const subscription =
        existing ||
        (await local.registration.pushManager.subscribe({
          applicationServerKey: applicationKey(settings.publicKey),
          userVisibleOnly: true,
        }))
      const language = browserLocale()
      try {
        await post(path, { ...subscription.toJSON(), locale: language })
      } catch (error) {
        if (!existing) await subscription.unsubscribe()
        throw error
      }
      return { ...settings, endpoint: subscription.endpoint, locale: language, status: "on" }
    },
    onSuccess: async (next, action) => {
      await cache.cancelQueries({ queryKey })
      cache.setQueryData(queryKey, next)
      if (next.status === "on" && (next.locale !== locale || next.locale !== browserLocale()))
        await cache.invalidateQueries({ queryKey: queryKey.slice(0, -1) })
      if (action === "disable" || next.status === "on")
        toast.success(t(action === "disable" ? "pushDisabled" : "pushEnabled"))
    },
    onError: (error) => {
      if (error.message !== "permission") void push.refetch()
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
  const enable = () =>
    change.mutate(
      Notification.permission === "granted"
        ? Promise.resolve(Notification.permission)
        : Notification.requestPermission(),
    )
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-3">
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
        {problem && <output className="block font-medium text-warning">{t(problem)}</output>}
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
      {change.isError && (
        <p role="alert" className="text-sm text-destructive">
          {problemDetail(
            change.error,
            t(change.error.message === "permission" ? "permission" : "pushError"),
          )}
        </p>
      )}
      {problem === "reconnectPush" && (
        <Button variant="outline" disabled={change.isPending} onClick={enable}>
          {t("enablePush")}
        </Button>
      )}
      {(problem === "noWorker" || problem === "denied" || problem === "pushStale" || push.isError) && (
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

"use client"

import { useMutation, useQuery } from "@tanstack/react-query"
import { BellOff, BellRing } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { api, post, problemDetail } from "@/shared/api"
import { useActor } from "@/shared/session"
import { Button, Card, Skeleton } from "@/shared/ui"

const path = "/api/notifications/push"
type Settings = {
  publicKey: string | null
  endpoint: string | null
  locale: string | null
  quietStart: number
  quietEnd: number
}

function applicationKey(value: string) {
  const key = atob(value.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(key, (c) => c.charCodeAt(0))
}

async function status(locale: string) {
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  const install =
    ios &&
    !window.matchMedia("(display-mode: standalone)").matches &&
    !("standalone" in navigator && navigator.standalone)
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
  const [settings, registration] = await Promise.all([
    api<Settings>(path),
    supported ? navigator.serviceWorker.getRegistration() : undefined,
  ])
  const subscription =
    registration && Notification.permission === "granted"
      ? await registration.pushManager.getSubscription()
      : null
  const rawKey = subscription?.options.applicationServerKey
  const currentKey = rawKey && new Uint8Array(rawKey)
  const keyChanged = !!(
    currentKey &&
    settings.publicKey &&
    !applicationKey(settings.publicKey).every((byte, i) => byte === currentKey[i])
  )
  let refreshFailed = false
  if (
    settings.endpoint &&
    subscription &&
    !keyChanged &&
    (settings.locale !== locale || settings.endpoint !== subscription.endpoint)
  ) {
    try {
      await post(path, { ...subscription.toJSON(), locale, previousEndpoint: settings.endpoint })
      settings.endpoint = subscription.endpoint
      settings.locale = locale
    } catch {
      refreshFailed = true
    }
  }
  const active = !keyChanged && subscription && settings.endpoint === subscription.endpoint
  const denied = supported && Notification.permission === "denied"
  return {
    ...settings,
    registration,
    subscription,
    install,
    supported,
    active,
    denied,
    keyChanged,
    refreshFailed,
  }
}

const hour = (value: number) => `${String(value).padStart(2, "0")}:00`

function usePushStatus(background = false) {
  const locale = useLocale()
  const actor = useActor()
  return useQuery({
    queryKey: ["push", actor.deviceId, locale],
    queryFn: () => status(locale),
    enabled:
      !background || (typeof Notification !== "undefined" && Notification.permission === "granted"),
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
}

export function PushSync() {
  usePushStatus(true)
  return null
}

export function PushSettings() {
  const t = useTranslations("calendar")
  const locale = useLocale()
  const push = usePushStatus()
  const change = useMutation({
    mutationFn: async (permission: Promise<NotificationPermission> | null) => {
      const settings = push.data
      if (!settings) throw new Error("unavailable")
      if (!permission) {
        await api(path, { method: "DELETE" })
        if (settings.endpoint === settings.subscription?.endpoint)
          await settings.subscription?.unsubscribe()
        return false
      }
      if (!settings.publicKey || !settings.registration) throw new Error("unavailable")
      if ((await permission) !== "granted") throw new Error("permission")
      // Reuse a browser registration left by a previous login with the same application key.
      if (settings.keyChanged) await settings.subscription?.unsubscribe()
      const existing = !settings.keyChanged && settings.subscription
      const subscription =
        existing ||
        (await settings.registration.pushManager.subscribe({
          applicationServerKey: applicationKey(settings.publicKey),
          userVisibleOnly: true,
        }))
      try {
        await post(path, { ...subscription.toJSON(), locale })
      } catch (error) {
        if (!existing) await subscription.unsubscribe()
        throw error
      }
      return true
    },
    onSuccess: (enabled) => toast.success(t(enabled ? "pushEnabled" : "pushDisabled")),
    onSettled: () => {
      void push.refetch()
    },
  })
  const state = push.data
  if (push.isPending)
    return (
      <Card className="space-y-4">
        <Skeleton className="h-6 w-3/5" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-11 w-36" />
      </Card>
    )
  if (!state || push.isError)
    return (
      <Card className="space-y-3">
        <h2>{t("push")}</h2>
        <p role="alert">{t("loadError")}</p>
        <Button variant="outline" onClick={() => push.refetch()}>
          {t("retryPush")}
        </Button>
      </Card>
    )
  const problem = state.install
    ? "ios"
    : !state.supported
      ? "unsupported"
      : state.denied
        ? "denied"
        : !state.publicKey
          ? "unconfigured"
          : !state.registration
            ? "noWorker"
            : null
  const disable = !!state.active || !!(state.endpoint && problem)
  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 font-heading text-xl font-semibold text-primary">
        {state.active ? (
          <BellRing className="size-5" aria-hidden="true" />
        ) : (
          <BellOff className="size-5" aria-hidden="true" />
        )}
        {t("push")}
      </h2>
      <p className="text-sm text-muted-foreground">{t("pushHelp")}</p>
      {state.quietStart !== state.quietEnd && (
        <p className="text-sm text-muted-foreground">
          {t("quiet", { start: hour(state.quietStart), end: hour(state.quietEnd) })}
        </p>
      )}
      {problem && <output className="block text-sm">{t(problem)}</output>}
      {!problem && state.endpoint && (!state.active || state.refreshFailed) && (
        <output className="block text-sm text-warning">{t("pushStale")}</output>
      )}
      {change.isError &&
        (change.error.message !== "permission" ||
          (!problem && Notification.permission === "default")) && (
          <p role="alert" className="text-sm text-destructive">
            {problemDetail(
              change.error,
              t(change.error.message === "permission" ? "permission" : "pushError"),
            )}
          </p>
        )}
      {(!problem || disable) && (
        <Button
          variant={disable ? "outline" : "default"}
          disabled={change.isPending || push.isFetching}
          onClick={() => change.mutate(disable ? null : Notification.requestPermission())}
        >
          {t(disable ? "disablePush" : "enablePush")}
        </Button>
      )}
      {!disable && state.endpoint && (
        <Button
          variant="ghost"
          disabled={change.isPending || push.isFetching}
          onClick={() => change.mutate(null)}
        >
          {t("disablePush")}
        </Button>
      )}
      {(problem === "noWorker" || problem === "denied" || state.refreshFailed) && (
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

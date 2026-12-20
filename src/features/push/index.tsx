"use client"

import { useMutation, useQuery } from "@tanstack/react-query"
import { BellOff, BellRing } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { api, post } from "@/shared/api"
import { useActor } from "@/shared/session"
import { Button, Card, Skeleton } from "@/shared/ui"

const path = "/api/notifications/push"
type Settings = {
  publicKey: string | null
  endpoint: string | null
  quietStart: number
  quietEnd: number
}

async function status() {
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
  const active = subscription && settings.endpoint === subscription.endpoint
  const denied = supported && Notification.permission === "denied"
  return { ...settings, registration, subscription, install, supported, active, denied }
}

const hour = (value: number) => `${String(value).padStart(2, "0")}:00`

export function PushSettings() {
  const t = useTranslations("calendar")
  const locale = useLocale()
  const actor = useActor()
  const push = useQuery({ queryKey: ["push", actor.deviceId], queryFn: status, staleTime: 0 })
  const change = useMutation({
    mutationFn: async (permission: Promise<NotificationPermission> | null) => {
      const settings = push.data
      if (!settings) throw new Error("unavailable")
      if (!permission) {
        await api(path, { method: "DELETE" })
        if (settings.active) await settings.subscription?.unsubscribe()
        return false
      }
      if (!settings.publicKey || !settings.registration) throw new Error("unavailable")
      if ((await permission) !== "granted") throw new Error("permission")
      if (settings.subscription) await settings.subscription.unsubscribe()
      const key = atob(settings.publicKey.replace(/-/g, "+").replace(/_/g, "/"))
      const subscription = await settings.registration.pushManager.subscribe({
        applicationServerKey: Uint8Array.from(key, (c) => c.charCodeAt(0)),
        userVisibleOnly: true,
      })
      try {
        await post(path, { ...subscription.toJSON(), locale })
      } catch (error) {
        await subscription.unsubscribe()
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
  if (push.isPending) return <Skeleton className="h-36" />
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
  const disable = state.active || !!(state.endpoint && problem)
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
      {change.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t(change.error.message === "permission" ? "permission" : "pushError")}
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
      {(problem === "noWorker" || problem === "denied") && (
        <Button variant="ghost" onClick={() => push.refetch()}>
          {t("retry")}
        </Button>
      )}
    </Card>
  )
}

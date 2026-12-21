"use client"

import { useEffect, useEffectEvent, useMemo } from "react"
import Link from "next/link"
import { useLocale } from "next-intl"
import { useQueryClient } from "@tanstack/react-query"
import { Fingerprint, LockKeyhole, RefreshCw, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { useActor } from "@/shared/session"
import { Button, buttonVariants, Card } from "@/shared/ui"
import { dateTime, translate } from "./locale"
import { registerWorker } from "./installer"
import {
  inspect,
  lock,
  messages,
  queue,
  refresh,
  unlock,
  unlocked,
  unsupported,
  useOffline,
} from "./model"
import { clearOffline, invalidate, load, watchVault } from "./storage"
import { checkActor, type QueueEvent } from "./sync"

function useText() {
  const locale = useLocale()
  return useMemo(() => translate(locale), [locale])
}

export function OfflineSync() {
  const actor = useActor()
  const t = useText()
  const cache = useQueryClient()
  const notify = useEffectEvent((key: "dropped" | "failed" | "queueLocked" | "notSaved") =>
    toast.error(t(key)),
  )
  useEffect(() => {
    let active = true
    let prepared = false
    let channel: MessageChannel | undefined
    const fail = () => {
      if (active) unsupported()
    }
    void load()
      .then(async (row) => {
        if (active && row && actor.deviceId !== row.deviceId) {
          await checkActor(actor)
          if (active) await clearOffline(row.deviceId)
        }
      })
      .catch(fail)
    if (!("serviceWorker" in navigator)) {
      unsupported()
      return () => {
        active = false
      }
    }
    let timeout: number
    const reset = () => {
      lock()
      if (prepared) void inspect(actor).catch(fail)
      else unsupported()
    }
    const failed = () => {
      if (active) unsupported("unprepared")
    }
    const prepare = () =>
      void registerWorker()
        .then((registration) => {
          if (!active) return
          void cache.invalidateQueries({ queryKey: ["push"] })
          channel?.port1.close()
          channel = new MessageChannel()
          const { port1, port2 } = channel
          port1.onmessage = ({ data }) => {
            port1.close()
            if (!active) return
            if (!data) return failed()
            prepared = !!(window.PublicKeyCredential && window.indexedDB && window.BroadcastChannel)
            if (prepared) void inspect(actor).catch(fail)
            else unsupported()
          }
          registration.active?.postMessage("prepare-offline", [port2])
        })
        .catch(failed)
    prepare()

    const unwatch = "BroadcastChannel" in window ? watchVault(reset) : undefined
    const report = (error: unknown) =>
      notify(error instanceof Error && error.message === "dropped" ? "dropped" : "failed")
    const sync = () => void refresh(actor).catch(report)
    let checking = false
    const verify = () => {
      if (checking) return
      checking = true
      window.clearTimeout(timeout)
      queueMicrotask(() => {
        checking = false
        if (!active) return
        if (unlocked()) void refresh(actor, { verify: true }).catch(report)
        else {
          void invalidate(actor.deviceId).catch(report)
          void checkActor(actor).catch(report)
        }
      })
    }
    const reconnect = () => {
      if (!prepared) prepare()
      verify()
    }
    const changed = (topic: unknown, fromServer = false) => {
      if (topic === "reconnect") {
        reconnect()
        return
      }
      if (typeof topic !== "string" || !["members", "devices", "cases", "calendar"].includes(topic))
        return
      if (fromServer && topic !== "calendar") {
        verify()
        return
      }
      if (!unlocked() || checking) return
      window.clearTimeout(timeout)
      timeout = window.setTimeout(sync, 500)
    }
    const onTopic = (event: Event) => changed((event as CustomEvent).detail, true)
    const unsubscribe = cache.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "invalidate")
        changed(event.query.queryKey[0])
    })
    const send = (event: Event) => {
      if (!unlocked()) {
        notify("queueLocked")
        return
      }
      event.preventDefault()
      const detail = (event as CustomEvent<QueueEvent>).detail
      detail.saved = queue(detail)
      void detail.saved.then(
        () => {
          if (active && navigator.onLine) sync()
        },
        () => notify("notSaved"),
      )
    }
    const chat = (event: Event) => {
      if (unlocked()) void messages((event as CustomEvent).detail).catch(report)
    }
    window.addEventListener("online", reconnect)
    window.addEventListener("solomon:invalidate", onTopic)
    window.addEventListener("solomon:queue", send)
    window.addEventListener("solomon:messages", chat)
    window.addEventListener("pagehide", lock)
    return () => {
      active = false
      channel?.port1.close()
      window.clearTimeout(timeout)
      window.removeEventListener("online", reconnect)
      window.removeEventListener("solomon:invalidate", onTopic)
      window.removeEventListener("solomon:queue", send)
      window.removeEventListener("solomon:messages", chat)
      window.removeEventListener("pagehide", lock)
      unsubscribe()
      unwatch?.()
      lock()
    }
  }, [actor, cache])
  const { count, status } = useOffline()
  if (!count) return null
  return (
    <aside className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning bg-card px-4 py-2 text-sm">
      <output>
        {t("pending", { count })} {status === "changed" && t("changed")}
      </output>
      <Link href="/settings#offline" className={buttonVariants({ variant: "outline" })}>
        {t("settings")}
      </Link>
    </aside>
  )
}

export function OfflineSettings() {
  const actor = useActor()
  const locale = useLocale()
  const t = useText()
  const { status, checkedAt, count, busy } = useOffline()
  const error = (reason: unknown) => {
    const code = reason instanceof Error ? reason.message : ""
    toast.error(t(code === "expired" || code === "unsupported" || code === "dropped" ? code : "error"))
  }
  const sync = () =>
    refresh(actor, {
      approve: (number, fingerprints) =>
        window.confirm(t("approve", { number, fingerprints: fingerprints.join("\n") })),
    }).catch(error)
  const disable = () => {
    if (window.confirm(t("remove"))) void clearOffline().catch(error)
  }
  return (
    <Card id="offline" className="space-y-3">
      <h2 className="flex items-center gap-2 font-heading text-xl font-semibold text-primary">
        <ShieldCheck className="size-5" aria-hidden="true" />
        {t("title")}
      </h2>
      <p className="text-sm text-muted-foreground">{t("help")}</p>
      <details className="text-sm">
        <summary className="cursor-pointer py-2 font-medium text-primary">{t("contents")}</summary>
        <p className="text-muted-foreground">{t("limits")}</p>
      </details>
      <output className="block text-sm" aria-atomic="true">
        {t(busy ? "working" : status)}
        {checkedAt > 0 && <> {t("checked", { date: dateTime(locale, checkedAt) })}</>}
        {count > 0 && <> {t("pending", { count })}</>}
      </output>
      <div className="flex flex-wrap gap-2">
        {(status === "off" || status === "locked") && (
          <Button type="button" disabled={busy} onClick={() => void unlock(actor).catch(error)}>
            <Fingerprint aria-hidden="true" />
            {t(status === "off" ? "enable" : "unlock")}
          </Button>
        )}
        {status === "unprepared" && (
          <Button type="button" onClick={() => location.reload()}>
            <RefreshCw aria-hidden="true" />
            {t("retry")}
          </Button>
        )}
        {checkedAt > 0 && (
          <>
            <Button type="button" disabled={busy} onClick={sync}>
              <RefreshCw aria-hidden="true" />
              {t("sync")}
            </Button>
            <Button type="button" variant="outline" onClick={lock}>
              <LockKeyhole aria-hidden="true" />
              {t("lock")}
            </Button>
          </>
        )}
        {(checkedAt > 0 || status === "locked") && (
          <Button type="button" variant="ghost" className="text-destructive" onClick={disable}>
            {t("disable")}
          </Button>
        )}
      </div>
    </Card>
  )
}

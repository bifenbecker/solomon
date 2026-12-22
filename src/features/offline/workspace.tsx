"use client"

import { useEffect, useEffectEvent, useMemo } from "react"
import { useLocale } from "next-intl"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { useActor } from "@/shared/session"
import { Button } from "@/shared/ui"
import { translate } from "./locale"
import { registerWorker } from "./installer"
import {
  lock,
  lockOffline,
  messages,
  provision,
  queue,
  refresh,
  unlock,
  unlocked,
  unsupported,
  useOffline,
} from "./model"
import { clearOffline, clearOtherDevice, invalidate, ttl, watchVault } from "./storage"
import { checkActor, type QueueEvent } from "./sync"

function useText() {
  const locale = useLocale()
  return useMemo(() => translate(locale), [locale])
}

export function OfflineSync() {
  const actor = useActor()
  const t = useText()
  const cache = useQueryClient()
  const { count, status, busy, checkedAt, protected: available } = useOffline()
  const notify = useEffectEvent((key: "dropped" | "failed" | "queueLocked" | "notSaved") =>
    toast.error(t(key)),
  )
  useEffect(() => {
    let active = true
    let prepared = false
    let channel: MessageChannel | undefined
    const isolated = clearOtherDevice(actor.deviceId, () => checkActor(actor))
    if (!navigator.serviceWorker || !window.indexedDB || !window.BroadcastChannel || !crypto.subtle) {
      void isolated.catch(() => notify("failed"))
      unsupported()
      return () => {
        active = false
      }
    }
    let timeout: number
    const report = (error: unknown) => {
      if (active && navigator.onLine)
        notify(error instanceof Error && error.message === "dropped" ? "dropped" : "failed")
    }
    const reset = () => {
      lock()
      if (prepared) void unlock(actor, "peer").catch(report)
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
            prepared = true
            void unlock(actor).catch(report)
          }
          registration.active?.postMessage("prepare-offline", [port2])
        })
        .catch(failed)
    void isolated.then(() => {
      if (!active) return
      if (!navigator.onLine && navigator.serviceWorker.controller) {
        location.reload()
      } else prepare()
    }, failed)

    const unwatch = watchVault(reset, actor.deviceId)
    const enroll = () => {
      if (prepared) void provision(actor).catch(report)
    }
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
        else
          void invalidate(actor.deviceId)
            .then(async () => {
              await checkActor(actor)
              if (active && prepared) await unlock(actor)
            })
            .catch(report)
      })
    }
    const reconnect = () => {
      if (!prepared) prepare()
      verify()
    }
    const resume = () => {
      if (prepared && !document.hidden && navigator.onLine && !unlocked())
        void unlock(actor).catch(report)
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
    window.addEventListener("pageshow", resume)
    document.addEventListener("visibilitychange", resume)
    window.addEventListener("solomon:invalidate", onTopic)
    window.addEventListener("solomon:queue", send)
    window.addEventListener("solomon:messages", chat)
    window.addEventListener("solomon:offline-prf", enroll)
    window.addEventListener("pagehide", lockOffline)
    return () => {
      active = false
      channel?.port1.close()
      window.clearTimeout(timeout)
      window.removeEventListener("online", reconnect)
      window.removeEventListener("pageshow", resume)
      document.removeEventListener("visibilitychange", resume)
      window.removeEventListener("solomon:invalidate", onTopic)
      window.removeEventListener("solomon:queue", send)
      window.removeEventListener("solomon:messages", chat)
      window.removeEventListener("solomon:offline-prf", enroll)
      window.removeEventListener("pagehide", lockOffline)
      unsubscribe()
      unwatch()
      lock()
    }
  }, [actor, cache])
  useEffect(() => {
    if (!checkedAt) return
    const id = window.setTimeout(
      () => {
        if (navigator.onLine && !document.hidden) void refresh(actor).catch(() => notify("failed"))
      },
      checkedAt + ttl - Date.now() - 60000,
    )
    return () => window.clearTimeout(id)
  }, [actor, checkedAt])
  const legacy = status === "legacy"
  if ((status === "ready" && !available && !count) || status === "unsupported")
    return <output className="mb-4 block text-sm text-muted-foreground">{t("unsupported")}</output>
  if (!count && !legacy && status !== "failed" && status !== "unprepared") return null
  const error = (reason: unknown) => {
    const code = reason instanceof Error ? reason.message : ""
    toast.error(t(code === "expired" || code === "dropped" ? code : "error"))
  }
  const sync = () =>
    refresh(actor, {
      approve: (number, fingerprints) =>
        window.confirm(t("approve", { number, fingerprints: fingerprints.join("\n") })),
    }).catch(error)
  const retry = () => {
    if (status === "unprepared") location.reload()
    else if (!unlocked()) void unlock(actor, legacy ? "migrate" : "auto").catch(error)
    else void sync()
  }
  return (
    <aside className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning bg-card px-4 py-2 text-sm">
      <output className="min-w-0 flex-1 basis-60">
        {status === "ready" && !available && t("unsupported")}
        {status !== "ready" && t(status)}
        {count > 0 && <> {t("pending", { count })}</>}
      </output>
      <Button type="button" variant="outline" disabled={busy} onClick={retry}>
        {t(legacy ? "migrate" : status === "unprepared" ? "retry" : "sync")}
      </Button>
      {legacy && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            if (window.confirm(t("remove")))
              void clearOffline()
                .then(() => location.reload())
                .catch(error)
          }}
        >
          {t("disable")}
        </Button>
      )}
    </aside>
  )
}

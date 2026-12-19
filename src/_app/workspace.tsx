"use client"
import { type ReactNode, useEffect, useState } from "react"
import { useTranslations } from "next-intl"
import { useQueryClient } from "@tanstack/react-query"
import { SessionContext, type Actor } from "@/shared/session"
import { Shell } from "@/widgets/shell"
import { toast } from "sonner"
import { OfflineSync, clearOffline } from "@/features/offline"
import { invalidate } from "@/features/offline/storage"

export function Workspace({ actor, children }: { actor: Actor; children: ReactNode }) {
  const cache = useQueryClient()
  const t = useTranslations("common")
  const [disconnected, setDisconnected] = useState(false)
  useEffect(() => {
    if (sessionStorage.getItem("solomon-invite") && ["/", "/cases"].includes(location.pathname)) {
      location.replace("/invite")
      return
    }
    if (sessionStorage.getItem("solomon-new-account")) {
      sessionStorage.removeItem("solomon-new-account")
      toast(t("keyHint"), {
        duration: 12000,
        action: { label: t("keyAction"), onClick: () => location.assign("/settings") },
      })
    }
    let active = true
    let reconnect = false
    const source = new EventSource("/api/events")
    function expire() {
      if (!active) return
      active = false
      source.close()
      cache.clear()
      void clearOffline().finally(() => location.replace("/"))
    }
    source.onmessage = ({ data }) => {
      const topics = new Set<string>(JSON.parse(data))
      for (const detail of topics)
        window.dispatchEvent(new CustomEvent("solomon:invalidate", { detail }))
      if (topics.has("members")) {
        topics.add("cases")
        topics.add("materials")
        topics.add("calendar")
        topics.add("mcp")
        topics.add("invite")
      }
      if (topics.has("cases")) {
        topics.add("notifications")
        topics.add("calendar")
        topics.add("materials")
        topics.add("mcp")
      }
      if (topics.has("calendar")) topics.add("cases")
      if (topics.has("cases")) topics.add("registry")
      if (topics.has("registry") || topics.has("notifications")) topics.add("today")
      for (const topic of topics) void cache.invalidateQueries({ queryKey: [topic] })
    }
    source.onerror = () => {
      reconnect = true
      setDisconnected(true)
      if (source.readyState === EventSource.CLOSED && navigator.onLine) {
        void fetch("/api/me", { cache: "no-store" })
          .then((res) => {
            if (res.status === 401 || res.status === 403) expire()
            else if (res.ok)
              void res.json().then(({ actor }) => {
                if (!actor) expire()
              })
          })
          .catch(() => {})
      }
    }
    source.onopen = () => {
      setDisconnected(false)
      if (reconnect) {
        window.dispatchEvent(new CustomEvent("solomon:invalidate", { detail: "reconnect" }))
        void cache.invalidateQueries()
      }
      reconnect = false
    }
    source.addEventListener("expired", expire)
    source.addEventListener("role", () => {
      source.close()
      cache.clear()
      void invalidate(actor.deviceId).finally(() => location.reload())
    })
    window.addEventListener("solomon:expired", expire)
    return () => {
      active = false
      source.close()
      window.removeEventListener("solomon:expired", expire)
    }
  }, [cache, actor.deviceId, t])
  return (
    <SessionContext value={actor}>
      <Shell>
        <OfflineSync />
        {disconnected && (
          <output className="mb-4 block rounded-lg border border-warning bg-card p-3 text-warning">
            {t("reconnecting")}
          </output>
        )}
        {children}
      </Shell>
    </SessionContext>
  )
}

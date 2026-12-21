"use client"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { useTranslations } from "next-intl"
import { useQueryClient } from "@tanstack/react-query"
import { readSession, writeSession, SessionContext, type Actor } from "@/shared/session"
import { Shell } from "@/widgets/shell"
import { toast } from "sonner"
import { OfflineSync, clearOffline } from "@/features/offline"
import { PushSync } from "@/features/push"
import { invalidate } from "@/features/offline/storage"
import { offlineSection } from "@/features/offline/section"

export function Workspace({
  actor: { id, deviceId, lawyer, name },
  children,
}: {
  actor: Actor
  children: ReactNode
}) {
  const actor = useMemo(() => ({ id, deviceId, lawyer, name }), [id, deviceId, lawyer, name])
  const cache = useQueryClient()
  const t = useTranslations("common")
  const [disconnected, setDisconnected] = useState(false)
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    const change = () => setOffline(!navigator.onLine)
    const navigate = (event: MouseEvent) => {
      if (
        navigator.onLine ||
        event.defaultPrevented ||
        event.button ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.origin !== location.origin ||
        link.target ||
        link.hasAttribute("download") ||
        link.getAttribute("href")?.startsWith("#")
      )
        return
      event.preventDefault()
      event.stopPropagation()
      if (!navigator.serviceWorker?.controller) {
        toast.error(t("offline"))
        return
      }
      if (document.querySelector("[data-unsent]") && !window.confirm(t("leaveDraft"))) return
      location.assign(`/offline#${offlineSection(new URL(link.href))}`)
    }
    change()
    window.addEventListener("online", change)
    window.addEventListener("offline", change)
    window.addEventListener("click", navigate, true)
    return () => {
      window.removeEventListener("online", change)
      window.removeEventListener("offline", change)
      window.removeEventListener("click", navigate, true)
    }
  }, [t])
  useEffect(() => {
    if (readSession("solomon-invite") && ["/", "/cases"].includes(location.pathname)) {
      location.replace("/invite")
      return
    }
    if (readSession("solomon-new-account")) {
      writeSession("solomon-new-account")
      toast.info(t("keyHint"), {
        duration: 12000,
        action: { label: t("keyAction"), onClick: () => location.assign("/settings") },
      })
    }
  }, [t])
  useEffect(() => {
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
      const progress = topics.delete("registry-progress")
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
      if (progress && !topics.has("registry"))
        void cache.invalidateQueries({ queryKey: ["registry", "status"] })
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
  }, [cache, actor.deviceId])
  return (
    <SessionContext value={actor}>
      <Shell>
        <OfflineSync />
        <PushSync />
        {offline ? (
          <aside
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning bg-card p-3 text-sm"
            aria-live="polite"
          >
            {t("offline")}
            <a className="font-semibold text-primary underline" href="/cases">
              {t("offlineOpen")}
            </a>
          </aside>
        ) : (
          disconnected && (
            <output className="mb-4 block rounded-lg border border-warning bg-card p-3 text-warning">
              {t("reconnecting")}
            </output>
          )
        )}
        {children}
      </Shell>
    </SessionContext>
  )
}

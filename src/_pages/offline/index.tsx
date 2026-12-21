"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { Fingerprint } from "lucide-react"
import { Providers } from "@/_app/providers"
import { browserLocale } from "@/shared/locale"
import { SessionContext } from "@/shared/session"
import { Brand, Button, buttonVariants, Card } from "@/shared/ui"
import { Shell } from "@/widgets/shell"
import { offlineSection } from "@/features/offline/section"
import {
  connected,
  load,
  readSnapshot,
  translate,
  ttl,
  valid,
  watchVault,
  type Reader,
} from "@/features/offline/reader"
import { Today } from "../today"
import { CalendarPage } from "../calendar"
import { OfflineCases } from "./cases"
import { OfflineChats, type Draft } from "./chats"

type Status = "loading" | "reconnecting" | "locked" | "working" | "expired" | "error" | "off" | "online"

const reconnectDelays = [1000, 2500]

function destination() {
  if (location.pathname !== "/offline") return location.pathname + location.search + location.hash
  const section = offlineSection(new URL(location.href))
  return ["cases", "calendar", "chats"].includes(section) ? `/${section}` : "/"
}

function SavedWorkspace({ reader, active }: { reader: Reader; active: () => boolean }) {
  const path = usePathname()
  const params = useSearchParams()
  const t = useTranslations("common")
  const offline = useTranslations("offline")
  const { data } = reader
  const [pending, setPending] = useState(data.queue.length)
  const [drafts, setDrafts] = useState(() => new Map<string, Draft>())
  const section = offlineSection(new URL(location.href))
  const caseId = path.startsWith("/cases/") ? path.split("/")[2] : (params.get("caseId") ?? undefined)
  const actor = {
    id: data.userId,
    deviceId: data.deviceId,
    name: data.name ?? "",
    lawyer: data.lawyer ?? data.cards.some((card) => card.role !== "client"),
  }
  useEffect(() => {
    function navigate(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const link = event.target instanceof Element && event.target.closest("a[href]")
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.origin !== location.origin ||
        link.target ||
        link.hasAttribute("download") ||
        link.getAttribute("href")?.startsWith("#")
      )
        return
      event.preventDefault()
      history.pushState(null, "", link.href)
    }
    if (location.pathname === "/offline") history.replaceState(null, "", destination())
    window.addEventListener("click", navigate, true)
    return () => window.removeEventListener("click", navigate, true)
  }, [])
  return (
    <Providers offline>
      <SessionContext value={actor}>
        <Shell>
          <aside
            className="mb-4 rounded-lg border border-warning bg-card p-3 text-sm"
            aria-live="polite"
          >
            {t("offline")} {pending > 0 && offline("pending", { count: pending })}
            {!actor.lawyer && section !== "calendar" && (
              <a className={buttonVariants({ variant: "link" })} href="/calendar">
                {offline("calendarTab")}
              </a>
            )}
            {navigator.onLine && (
              <Button variant="link" onClick={() => location.reload()}>
                {offline("reconnect")}
              </Button>
            )}
          </aside>
          {section === "today" && actor.lawyer ? (
            <Today saved={data} />
          ) : section === "cases" || section === "today" ? (
            <OfflineCases key={path} cards={data.cards} caseId={caseId} />
          ) : section === "calendar" ? (
            <CalendarPage
              key={params.toString()}
              initialDate={params.get("date") ?? undefined}
              saved={data}
            />
          ) : section === "chats" ? (
            <OfflineChats
              reader={reader}
              drafts={drafts}
              update={(key, value, previous) =>
                setDrafts((current) =>
                  previous && current.get(key) !== previous ? current : new Map(current).set(key, value),
                )
              }
              caseId={caseId}
              clientId={params.get("clientId") ?? undefined}
              enqueue={async (id, client, text) => {
                const next = await reader.queue(id, client, text, active)
                if (active()) setPending(next.queue.length)
              }}
            />
          ) : (
            <output>{offline("onlineOnly")}</output>
          )}
        </Shell>
      </SessionContext>
    </Providers>
  )
}

export function OfflinePage() {
  const [locale, setLocale] = useState(useLocale())
  const t = translate(locale)
  const [status, setStatus] = useState<Status>("loading")
  const [reader, setReader] = useState<Reader>()
  const [legacy, setLegacy] = useState(false)
  const data = reader?.data
  const attempt = useRef(0)
  const retryTimer = useRef<number | undefined>(undefined)
  function cancel() {
    attempt.current++
    window.clearTimeout(retryTimer.current)
  }
  function lock(next: Status = "locked") {
    cancel()
    setReader(undefined)
    setStatus(next)
  }
  useEffect(() => {
    const check = (reconnected = false, retry = 0) => {
      const current = ++attempt.current
      void connected(reconnected)
        .then(async (reachable) => {
          if (current !== attempt.current) return
          if (!reachable && reconnected && navigator.onLine && retry < reconnectDelays.length) {
            retryTimer.current = window.setTimeout(() => {
              if (current === attempt.current) check(true, retry + 1)
            }, reconnectDelays[retry])
            return
          }
          const row = await load()
          if (current !== attempt.current) return
          const language = browserLocale()
          document.documentElement.lang = language
          setLocale(language)
          if (reachable && (reconnected || location.pathname === "/offline")) {
            if (location.pathname === "/offline") location.replace(destination())
            else location.reload()
            return
          }
          setLegacy(!!row && "credentialId" in row)
          if (!reachable && row && !row.stale && "key" in row) await unlock()
          else setStatus(!row ? "off" : reachable ? "online" : row.stale ? "expired" : "locked")
        })
        .catch(() => {
          if (current === attempt.current) lock("error")
        })
    }
    const reset = () => {
      lock("loading")
      check()
    }
    const online = () => {
      lock("reconnecting")
      check(true)
    }
    const hide = () => lock("loading")
    const visibility = () => (document.hidden ? hide() : reset())
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) reset()
    }
    const unwatch =
      "BroadcastChannel" in window
        ? watchVault(() => {
            if (!navigator.onLine) reset()
            else online()
          })
        : undefined
    check()
    document.addEventListener("visibilitychange", visibility)
    window.addEventListener("pageshow", restore)
    window.addEventListener("pagehide", hide)
    window.addEventListener("online", online)
    window.addEventListener("offline", reset)
    return () => {
      cancel()
      unwatch?.()
      document.removeEventListener("visibilitychange", visibility)
      window.removeEventListener("pageshow", restore)
      window.removeEventListener("pagehide", hide)
      window.removeEventListener("online", online)
      window.removeEventListener("offline", reset)
    }
  }, [])
  useEffect(() => {
    if (!data) return
    const timer = window.setTimeout(() => lock("expired"), data.checkedAt + ttl - Date.now())
    return () => window.clearTimeout(timer)
  }, [data])
  async function unlock() {
    const current = ++attempt.current
    setStatus("working")
    try {
      const unlocked = await readSnapshot()
      if (current !== attempt.current) return
      if (document.hidden || !valid(unlocked.data.checkedAt)) lock("expired")
      else setReader(unlocked)
    } catch (error) {
      if (current !== attempt.current) return
      const code = error instanceof Error ? error.message : ""
      lock(code === "expired" || code === "off" || code === "online" ? code : "error")
    }
  }
  if (reader) {
    const current = attempt.current
    return (
      <SavedWorkspace reader={reader} active={() => current === attempt.current && !document.hidden} />
    )
  }
  return (
    <main
      id="solomon-offline"
      lang={locale}
      className="mx-auto max-w-xl space-y-5 px-4 pt-[max(1.5rem,env(safe-area-inset-top))]"
    >
      <Brand />
      <Card className="space-y-4">
        <output className="block">{t(status)}</output>
        <div className="flex flex-wrap gap-2">
          {(status === "locked" || status === "error") && (
            <Button onClick={legacy ? unlock : () => location.reload()}>
              {legacy && <Fingerprint aria-hidden="true" />}
              {t(legacy ? "unlock" : "retry")}
            </Button>
          )}
          {status !== "loading" && status !== "working" && status !== "reconnecting" && (
            <button
              type="button"
              className={buttonVariants({ variant: "outline" })}
              onClick={() => location.replace(destination())}
            >
              {t("reconnect")}
            </button>
          )}
        </div>
      </Card>
    </main>
  )
}

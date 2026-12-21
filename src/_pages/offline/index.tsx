"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { useLocale } from "next-intl"
import { browserLocale } from "@/shared/locale"
import {
  CalendarDays,
  Fingerprint,
  FolderClosed,
  LayoutDashboard,
  MessagesSquare,
  WifiOff,
} from "lucide-react"
import { Brand, Button, buttonVariants, Card, Field, FieldError, Label, Textarea } from "@/shared/ui"
import { offlineSection } from "@/features/offline/section"
import {
  connected,
  dateTime,
  load,
  readSnapshot,
  translate,
  ttl,
  valid,
  watchVault,
  type Reader,
} from "@/features/offline/reader"

type Status = "loading" | "reconnecting" | "locked" | "working" | "expired" | "error" | "off" | "online"

const reconnectDelays = [1000, 2500]

const sections = [
  ["today", "today", LayoutDashboard],
  ["cases", "caseTab", FolderClosed],
  ["chats", "chats", MessagesSquare],
  ["calendar", "calendarTab", CalendarDays],
] as const

type Section = (typeof sections)[number][0]
const onlineRoutes: Record<Section, string> = {
  today: "/",
  cases: "/cases",
  chats: "/chats",
  calendar: "/calendar",
}

function watchSection(change: () => void) {
  window.addEventListener("hashchange", change)
  return () => window.removeEventListener("hashchange", change)
}

function currentSection() {
  const target = offlineSection(new URL(location.href))
  return sections.find(([id]) => id === target)
}

type Enqueue = (caseId: string, clientId: string | undefined, text: string) => Promise<void>

function Composer({
  card,
  locale,
  enqueue,
  draft,
}: {
  card: Reader["data"]["cards"][number]
  locale: string
  enqueue: Enqueue
  draft: Reader["draft"]
}) {
  const t = translate(locale)
  const [texts, setTexts] = useState(
    () =>
      new Map(
        card.dialogs?.map((dialog) => [dialog.clientId, { value: dialog.draft ?? "", edited: false }]),
      ),
  )
  const [selected, setSelected] = useState(card.dialogs?.length === 1 ? 0 : -1)
  const [status, setStatus] = useState<"working" | "queued" | "notSaved">()
  const busy = status === "working"
  if (!card.dialogs?.length) return null
  const dialog = card.dialogs[selected]
  const clientId = dialog?.clientId
  const entry = dialog && texts.get(clientId)
  const text = entry?.value ?? ""
  const blank = !!entry?.edited && !text.trim()
  const messages = card.messages.filter((item) => dialog && item.clientId === (clientId ?? null))
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-3 font-semibold text-primary">
        {t("messages")}
      </summary>
      <form
        className="space-y-3 pb-3"
        onSubmit={async (event) => {
          event.preventDefault()
          if (busy || !dialog || !text.trim()) return
          setStatus("working")
          try {
            await enqueue(card.id, clientId, text)
            setTexts((previous) => new Map(previous).set(clientId, { value: "", edited: false }))
            setStatus("queued")
          } catch {
            setStatus("notSaved")
          }
        }}
      >
        <label className="block">
          <span data-required={card.dialogs.length > 1 || undefined}>{t("dialog")}</span>
          <select
            className="mt-1 min-h-11 w-full rounded-lg border bg-background px-2"
            required={card.dialogs.length > 1}
            value={selected < 0 ? "" : selected}
            disabled={busy || card.dialogs.length === 1}
            onChange={(event) => {
              setSelected(Number(event.target.value))
              setStatus(undefined)
            }}
          >
            {card.dialogs.length > 1 && (
              <option value="" disabled>
                {t("choose")}
              </option>
            )}
            {card.dialogs.map((dialog, index) => (
              <option key={dialog.clientId ?? ""} value={index}>
                {card.role === "client"
                  ? t("lawyers")
                  : dialog.clientId
                    ? t("shared", { name: dialog.name ?? "" })
                    : t("internal")}
                {texts.get(dialog.clientId)?.value && ` · ${t("draft")}`}
              </option>
            ))}
          </select>
        </label>
        {(card.legacyMessages || card.messages.some((item) => item.clientId === undefined)) && (
          <p className="text-sm text-muted-foreground">{t("legacyMessages")}</p>
        )}
        {!!messages.length && (
          <ol className="space-y-2">
            {messages.map((item, index) => (
              <li key={`${item.at}-${index}`} className="rounded-lg bg-muted p-3">
                <p className="font-medium">{item.author}</p>
                <time className="text-xs text-muted-foreground" dateTime={item.at}>
                  {dateTime(locale, item.at)}
                </time>
                <p className="mt-1 whitespace-pre-wrap">{item.text}</p>
              </li>
            ))}
          </ol>
        )}
        <Field>
          <Label htmlFor={`message-${card.id}`}>{t("message")}</Label>
          <Textarea
            required
            id={`message-${card.id}`}
            aria-invalid={blank}
            aria-describedby={blank ? `message-error-${card.id}` : undefined}
            maxLength={8000}
            value={text}
            autoComplete="off"
            spellCheck={false}
            disabled={busy || !dialog}
            onChange={(event) => {
              const value = event.target.value
              setTexts((previous) => new Map(previous).set(clientId, { value, edited: true }))
              setStatus(undefined)
              void draft(card.id, clientId, value).catch(() =>
                setStatus((current) => current ?? "notSaved"),
              )
            }}
          />
          <FieldError id={`message-error-${card.id}`}>{blank && t("enterText")}</FieldError>
        </Field>
        <p className="text-muted-foreground">{t("signing")}</p>
        <Button type="submit" disabled={busy || !text.trim()}>
          {t("enqueue")}
        </Button>
        <output className="block">{status && t(status)}</output>
      </form>
    </details>
  )
}

function Content({
  reader,
  locale,
  enqueue,
  section,
}: {
  reader: Reader
  locale: string
  enqueue: Enqueue
  section: Section
}) {
  const { data, draft } = reader
  const t = translate(locale)
  const date = new Intl.DateTimeFormat(locale, { timeZone: "Europe/Kyiv" })
  const today = date.format()
  const events =
    section === "today"
      ? data.events.filter((item) => date.format(new Date(item.startsAt)) === today)
      : data.events
  const chats = data.cards.filter((card) => card.dialogs?.length)
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {t("checked", { date: dateTime(locale, data.checkedAt) })}
      </p>
      {!!data.queue.length && (
        <output className="block rounded-lg border border-warning p-3 text-sm">
          {t("pending", { count: data.queue.length })}
        </output>
      )}
      {(section === "today" || section === "calendar") && (
        <Card>
          <h2 className="flex items-center gap-2 font-heading text-xl font-semibold text-primary">
            <CalendarDays aria-hidden="true" className="size-5" />
            {t(section === "today" ? "today" : "calendar")}
          </h2>
          <ul className="divide-y">
            {events.map((event) => (
              <li key={event.id} className="space-y-1 py-3 text-sm">
                <time className="font-semibold" dateTime={event.startsAt}>
                  {dateTime(locale, event.startsAt)}
                </time>
                <p>
                  {event.title || t(event.kind)} {event.caseNumber}
                </p>
                <p className="text-muted-foreground">
                  {[event.court, event.room].filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
          {!events.length && <p className="mt-3 text-sm text-muted-foreground">{t("noEvents")}</p>}
        </Card>
      )}
      {section === "cases" && (
        <Card>
          <h2 className="flex items-center gap-2 font-heading text-xl font-semibold text-primary">
            <FolderClosed aria-hidden="true" className="size-5" />
            {t("cases")}
          </h2>
          <ul className="divide-y">
            {data.cards.map((card) => (
              <li key={card.id} className="space-y-1 py-3 text-sm">
                <h3 className="font-semibold text-primary">{card.number}</h3>
                <p>{card.court}</p>
                <p className="text-muted-foreground">{card.stage}</p>
                {card.nextHearing && (
                  <p>
                    {t("hearing")}: {dateTime(locale, card.nextHearing)}
                  </p>
                )}
                {card.nextDeadline && (
                  <p>
                    {t("deadline")}: {dateTime(locale, card.nextDeadline)}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {!data.cards.length && <p className="mt-3 text-sm text-muted-foreground">{t("noCases")}</p>}
        </Card>
      )}
      <Card hidden={section !== "chats"}>
        <h2 className="flex items-center gap-2 font-heading text-xl font-semibold text-primary">
          <MessagesSquare aria-hidden="true" className="size-5" />
          {t("chats")}
        </h2>
        <ul className="divide-y">
          {chats.map((card) => (
            <li key={card.id} className="py-3 text-sm">
              <h3 className="font-semibold">
                {[card.number, card.court?.trim()].filter(Boolean).join(" · ")}
              </h3>
              <Composer card={card} locale={locale} enqueue={enqueue} draft={draft} />
            </li>
          ))}
        </ul>
        {!chats.length && <p className="mt-3 text-sm text-muted-foreground">{t("noChats")}</p>}
      </Card>
    </>
  )
}

export function OfflinePage() {
  const [locale, setLocale] = useState(useLocale())
  const t = translate(locale)
  const [status, setStatus] = useState<Status>("loading")
  const [reader, setReader] = useState<Reader>()
  const [legacy, setLegacy] = useState(false)
  const section = useSyncExternalStore(watchSection, currentSection, () => undefined)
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
            const section = currentSection()
            const target = section ? onlineRoutes[section[0]] : "/"
            if (location.pathname === target) location.reload()
            else location.replace(target)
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
  const enqueue: Enqueue = async (caseId, clientId, text) => {
    if (!reader) throw new Error("locked")
    const current = attempt.current
    const active = () => current === attempt.current && !document.hidden
    const next = await reader.queue(caseId, clientId, text, active)
    if (active()) setReader({ ...reader, data: next })
  }
  const reconnect = (
    <a
      className={buttonVariants({ variant: "outline" })}
      href={section ? onlineRoutes[section[0]] : "/"}
      onClick={(event) => {
        if (location.pathname === event.currentTarget.pathname) {
          event.preventDefault()
          location.reload()
        }
      }}
    >
      {t("reconnect")}
    </a>
  )
  return (
    <main
      id="solomon-offline"
      lang={locale}
      className="mx-auto max-w-3xl space-y-5 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] [overflow-wrap:anywhere]"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Brand />
        {data && reconnect}
      </header>
      <h1 className="flex items-center gap-2 font-heading text-2xl font-semibold text-primary">
        <WifiOff aria-hidden="true" className="size-5" />
        {t("title")}
      </h1>
      {status !== "online" && (
        <nav
          aria-label={t("title")}
          className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 gap-1 border-t bg-card p-1 pb-[max(.25rem,env(safe-area-inset-bottom))] sm:static sm:rounded-xl sm:border"
        >
          {sections.map(([id, label, Icon]) => (
            <a
              href={`#${id}`}
              key={id}
              aria-current={section?.[0] === id ? "page" : undefined}
              className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg text-xs font-medium text-muted-foreground aria-[current=page]:bg-secondary aria-[current=page]:font-bold aria-[current=page]:text-primary"
              onClick={() => window.scrollTo(0, 0)}
            >
              <Icon aria-hidden="true" className="size-5" />
              {t(label)}
            </a>
          ))}
        </nav>
      )}
      {!section && status !== "loading" && status !== "reconnecting" && status !== "online" && (
        <output className="block">{t("onlineOnly")}</output>
      )}
      {reader ? (
        <Content reader={reader} locale={locale} enqueue={enqueue} section={section?.[0] ?? "cases"} />
      ) : (
        <Card className="max-w-xl space-y-4">
          {section && status !== "online" && (
            <h2 className="text-xl font-semibold text-primary">{t(section[1])}</h2>
          )}
          <output className="block">{t(status)}</output>
          <div className="flex flex-wrap gap-2">
            {(status === "locked" || status === "error") && (
              <Button onClick={legacy ? unlock : () => location.reload()}>
                {legacy && <Fingerprint aria-hidden="true" />}
                {t(legacy ? "unlock" : "retry")}
              </Button>
            )}
            {reconnect}
          </div>
        </Card>
      )}
    </main>
  )
}

"use client"

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useInfiniteQuery } from "@tanstack/react-query"
import {
  Check,
  CheckCheck,
  Download,
  FileLock2,
  LockKeyhole,
  MessagesSquare,
  NotebookPen,
} from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { api, post } from "@/shared/api"
import { cn } from "@/shared/lib/utils"
import { useActor } from "@/shared/session"
import { useOfflineReady } from "@/features/offline/model"
import { Button, ListSkeleton, Skeleton } from "@/shared/ui"
import { Conversation, type Match } from "./conversation"
import {
  accessLost,
  base,
  decrypt,
  download,
  type Content,
  type Item,
  type Page,
  type Scope,
} from "./model"

type Opened = { item: Item; data: Content | null }

function contentFor(opened: Map<string, Opened>, item: Item) {
  const entry = opened.get(item.id)
  const previous = entry?.item
  if (
    !previous ||
    previous.cipher !== item.cipher ||
    previous.authorId !== item.authorId ||
    previous.kind !== item.kind ||
    previous.attachment !== item.attachment ||
    previous.at !== item.at ||
    previous.caseId !== item.caseId ||
    previous.clientId !== item.clientId
  )
    return undefined
  return entry.data
}

function useContents(items: Item[], scope: Scope) {
  const [opened, setOpened] = useState(() => new Map<string, Opened>())
  useEffect(() => {
    let active = true
    const missing = items.filter((item) => contentFor(opened, item) === undefined).slice(0, 30)
    if (!missing.length) return
    void Promise.all(
      missing.map(async (item) => {
        const data = await decrypt(item, scope).catch(() => null)
        return { item, data }
      }),
    ).then((results) => {
      if (!active) return
      setOpened((previous) => {
        const next = new Map(previous)
        for (const result of results) next.set(result.item.id, result)
        return next
      })
    })
    return () => {
      active = false
    }
  }, [items, opened, scope])
  const retry = useCallback((id: string) => {
    setOpened((previous) => {
      const next = new Map(previous)
      next.delete(id)
      return next
    })
  }, [])
  return { opened, retry }
}

function useChat(items: Item[], opened: Map<string, Opened>, scope: Scope, userId: string) {
  const viewport = useRef<HTMLElement>(null)
  const acknowledged = useRef<Map<string, 1 | 2> | null>(null)
  const chat = scope.kind === "chat"
  const offlineReady = useOfflineReady()
  const published = useRef<string>("")
  useEffect(() => {
    if (!chat || !offlineReady) return
    const recent = items
      .slice(0, 20)
      .flatMap((item) => {
        const text = contentFor(opened, item)?.text
        return text ? [{ text, author: item.author, at: item.at }] : []
      })
      .reverse()
    if (recent.length) {
      const detail = { caseId: scope.caseId, clientId: scope.clientId ?? null, items: recent }
      const signature = JSON.stringify(detail)
      if (published.current === signature) return
      published.current = signature
      window.dispatchEvent(new CustomEvent("solomon:messages", { detail }))
    }
  }, [chat, offlineReady, scope.caseId, scope.clientId, items, opened])
  useEffect(() => {
    const root = viewport.current
    if (!chat || !root) return
    const receipts = (acknowledged.current ??= new Map<string, 1 | 2>())
    const pending = new Set(
      items
        .filter(
          (item) =>
            item.authorId !== userId &&
            item.status !== 2 &&
            receipts.get(item.id) !== 2 &&
            contentFor(opened, item),
        )
        .map((item) => item.id),
    )
    if (!pending.size) return
    const ack = (ids: string[], read: boolean) => {
      const status = read ? 2 : 1
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100)
        for (const id of batch) receipts.set(id, status)
        void post(`${base}/receipts`, { caseId: scope.caseId, ids: batch, read }).catch(() => {
          for (const id of batch) if (receipts.get(id) === status) receipts.delete(id)
        })
      }
    }
    const visible = new Set<string>()
    function markRead() {
      if (document.visibilityState !== "visible") return
      const ids = [...visible].filter((id) => pending.delete(id))
      ack(ids, true)
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target.id)
        else visible.delete(entry.target.id)
      }
      markRead()
    })
    for (const element of root.querySelectorAll("article")) {
      if (pending.has(element.id)) observer.observe(element)
    }
    ack(
      items
        .filter((item) => !item.status && pending.has(item.id) && !receipts.has(item.id))
        .map((item) => item.id),
      false,
    )
    document.addEventListener("visibilitychange", markRead)
    return () => {
      observer.disconnect()
      document.removeEventListener("visibilitychange", markRead)
    }
  }, [chat, userId, scope.caseId, items, opened])
  return viewport
}

function highlight(text: string, match?: Match) {
  if (!match) return text
  return (
    <>
      {text.slice(0, match.start)}
      <mark className="rounded-sm bg-amber-200 text-primary">{text.slice(match.start, match.end)}</mark>
      {text.slice(match.end)}
    </>
  )
}

const Entry = memo(function Entry({
  item,
  content,
  own,
  time,
  grouped,
  match,
  retry,
}: {
  item: Item
  content: Content | null | undefined
  own: boolean
  time?: string
  grouped: boolean
  match?: Match
  retry: (id: string) => void
}) {
  const t = useTranslations("materials")
  const locale = useLocale()
  const [busy, setBusy] = useState(false)
  const attachment = content?.file
  const chat = !!time
  const status = item.status === 2 ? t("read") : item.status === 1 ? t("delivered") : t("sent")
  const hint = item.status === 2 ? t("readHint") : item.status === 1 ? t("deliveredHint") : status
  async function save() {
    if (!attachment) return
    setBusy(true)
    try {
      await download(item, attachment)
    } catch {
      toast.error(t("downloadError"))
    } finally {
      setBusy(false)
    }
  }
  return (
    <article
      id={item.id}
      className={cn(
        "min-w-0 wrap-anywhere",
        chat
          ? "w-fit max-w-[90%] rounded-2xl px-3 py-2 shadow-card sm:max-w-[min(78%,42rem)] sm:px-3.5"
          : "py-4 first:pt-0 last:pb-0",
        chat && (own ? "ml-auto rounded-br-sm bg-accent/20" : "rounded-bl-sm bg-card"),
        chat && (grouped ? "mt-1" : "mt-3"),
        grouped && (own ? "rounded-tr-sm" : "rounded-tl-sm"),
        match && "ring-2 ring-ring ring-offset-2 ring-offset-muted",
      )}
    >
      <header
        className={cn(
          "mb-1 flex flex-wrap items-center gap-x-3 gap-y-1",
          chat && (own || grouped) && "sr-only",
        )}
      >
        <strong className="text-sm font-semibold text-primary">{own ? t("you") : item.author}</strong>
        {!chat && (
          <time dateTime={item.at} className="text-xs tabular-nums text-muted-foreground">
            {new Date(item.at).toLocaleString(locale, {
              dateStyle: "short",
              timeStyle: "short",
              timeZone: "Europe/Kyiv",
            })}
          </time>
        )}
      </header>
      {content === undefined ? (
        <Skeleton className="my-2 h-5 w-32 max-w-full" />
      ) : !content ? (
        <p className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 basis-36">{t("locked")}</span>
          <Button size="sm" variant="outline" onClick={() => retry(item.id)}>
            {t("retry")}
          </Button>
        </p>
      ) : (
        <>
          {content.text && <p className="whitespace-pre-wrap">{highlight(content.text, match)}</p>}
          {attachment && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={save}
              className={cn(
                "flex w-full max-w-full justify-start text-left sm:w-fit",
                content.text && "mt-2",
                chat && "rounded-xl border-none bg-primary/5 px-2.5 hover:bg-primary/10",
              )}
            >
              <FileLock2 className={chat ? "size-5" : undefined} aria-hidden="true" />
              <span className="min-w-0 flex-1 wrap-anywhere">
                {attachment.name}
                <span className="block text-xs font-normal text-muted-foreground">
                  {busy ? t("downloading") : t("download")} ·{" "}
                  {t("size", { kb: Math.ceil(attachment.size / 1024) })}
                </span>
              </span>
              <Download className="ml-auto" aria-hidden="true" />
            </Button>
          )}
        </>
      )}
      {chat && (
        <footer className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 text-xs text-muted-foreground">
          <time dateTime={item.at} className="tabular-nums">
            {time}
          </time>
          {own && (
            <span
              title={hint}
              className={cn(
                "inline-flex items-center gap-1",
                item.status === 2 && "font-medium text-success",
              )}
            >
              <span className="sr-only">{hint}</span>
              {item.status ? (
                <CheckCheck className="size-4" aria-hidden="true" />
              ) : (
                <Check className="size-4" aria-hidden="true" />
              )}
              <span aria-hidden="true">{status}</span>
            </span>
          )}
        </footer>
      )}
    </article>
  )
})

export function Feed({
  scope,
  onDenied,
  query,
  search,
}: {
  scope: Scope
  onDenied: (error: unknown) => void
  query?: string
  search: (value?: string) => void
}) {
  const actor = useActor()
  const t = useTranslations("materials")
  const locale = useLocale()
  const chat = scope.kind === "chat"
  const stream = useInfiniteQuery({
    queryKey: ["materials", scope.caseId, actor.deviceId, scope.kind, scope.clientId],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams(scope)
      if (pageParam) params.set("before", pageParam)
      return api<Page>(`${base}?${params}`, { signal })
    },
    getNextPageParam: (last) => last.next,
    staleTime: 0,
    gcTime: 0,
  })
  const denied = accessLost(stream.error)
  useEffect(() => {
    if (denied) onDenied(stream.error)
  }, [denied, stream.error, onDenied])
  const items = useMemo(
    () => (denied ? [] : (stream.data?.pages.flatMap((page) => page.items) ?? [])),
    [stream.data, denied],
  )
  const { opened, retry } = useContents(items, scope)
  const viewport = useChat(items, opened, scope, actor.id)
  const timeline = useMemo(() => {
    if (!chat) return items.map((item) => ({ item, day: undefined, time: undefined, grouped: false }))
    const timeZone = "Europe/Kyiv"
    const day = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone,
    })
    const clock = new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone,
    })
    let previousDay = ""
    let previousTime = 0
    return items.toReversed().map((item, index, list) => {
      const date = new Date(item.at)
      const label = day.format(date)
      const newDay = label !== previousDay
      const grouped =
        !newDay &&
        list[index - 1]?.authorId === item.authorId &&
        Math.abs(date.getTime() - previousTime) < 300_000
      previousDay = label
      previousTime = date.getTime()
      return { item, day: newDay ? label : undefined, time: clock.format(date), grouped }
    })
  }, [chat, items, locale])
  const rows = useMemo(
    () => timeline.map((row) => ({ ...row, content: contentFor(opened, row.item) })),
    [timeline, opened],
  )
  const Icon = chat ? MessagesSquare : scope.kind === "notes" ? NotebookPen : FileLock2
  const warning = stream.isError && !stream.isFetchNextPageError && (
    <div role="alert" className="space-y-2 p-4 text-sm text-destructive">
      <p>{t("loadError")}</p>
      <Button variant="outline" onClick={() => void stream.refetch()}>
        {t("retry")}
      </Button>
    </div>
  )
  if (denied || (warning && !stream.data)) return warning
  const more = stream.hasNextPage && (
    <Button
      className={cn("mx-auto flex", chat && "rounded-full border-border shadow-card")}
      variant="outline"
      size="sm"
      disabled={stream.isFetchingNextPage}
      onClick={() => void stream.fetchNextPage()}
    >
      {stream.isFetchNextPageError ? t("retry") : stream.isFetchingNextPage ? t("loading") : t("more")}
    </Button>
  )
  function entries(match?: Match) {
    if (stream.isPending) return <ListSkeleton variant={chat ? "chat" : "documents"} />
    if (!items.length)
      return (
        <div className="flex min-h-full flex-col items-center justify-center gap-2 px-3 py-4 text-center">
          <span
            className={cn(
              chat && "mb-1 grid size-14 place-items-center rounded-full bg-card shadow-card",
            )}
          >
            <Icon className="size-7 text-primary" aria-hidden="true" />
          </span>
          <p className="font-semibold text-primary">{t(`empty.${scope.kind}`)}</p>
          <p className="max-w-sm text-sm text-muted-foreground">{t(`hint.${scope.kind}`)}</p>
        </div>
      )
    return rows.map(({ item, content, day, time, grouped }) => {
      return (
        <Fragment key={item.id}>
          {day && (
            <div className="mt-4 flex justify-center first:mt-0">
              <time
                dateTime={item.at}
                className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary"
              >
                {day}
              </time>
            </div>
          )}
          <Entry
            item={item}
            content={content}
            own={actor.id === item.authorId}
            time={time}
            grouped={grouped}
            match={match?.id === item.id ? match : undefined}
            retry={retry}
          />
        </Fragment>
      )
    })
  }
  return (
    <>
      {warning}
      {chat ? (
        <Conversation viewport={viewport} rows={rows} query={query} search={search} more={more}>
          {entries}
        </Conversation>
      ) : (
        <div className="max-h-[65dvh] divide-y overflow-auto p-3 sm:p-4">
          {entries()}
          {more}
        </div>
      )}
    </>
  )
}

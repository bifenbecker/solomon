"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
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
import { Button, Skeleton } from "@/shared/ui"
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
  const [opened, setOpened] = useState<Map<string, Opened>>(new Map())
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
  function retry(id: string) {
    setOpened((previous) => {
      const next = new Map(previous)
      next.delete(id)
      return next
    })
  }
  return { opened, retry }
}

function useChat(items: Item[], opened: Map<string, Opened>, scope: Scope, userId: string) {
  const viewport = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ element: HTMLElement; offset: number } | null>(null)
  const chat = scope.kind === "chat"
  useLayoutEffect(() => {
    const root = viewport.current
    if (!root || !chat) return
    const saved = anchor.current
    if (!saved) root.scrollTop = root.scrollHeight
    else if (root.contains(saved.element)) {
      root.scrollTop +=
        saved.element.getBoundingClientRect().top - root.getBoundingClientRect().top - saved.offset
    }
    const scroll = () => {
      if (root.scrollHeight - root.clientHeight - root.scrollTop < 48) {
        anchor.current = null
        return
      }
      const top = root.getBoundingClientRect().top
      for (const element of root.querySelectorAll("article")) {
        const bounds = element.getBoundingClientRect()
        if (bounds.bottom <= top) continue
        anchor.current = { element, offset: bounds.top - top }
        break
      }
    }
    scroll()
    root.addEventListener("scroll", scroll)
    return () => root.removeEventListener("scroll", scroll)
  }, [chat, items, opened])
  useEffect(() => {
    if (!chat) return
    const recent = items
      .slice(0, 20)
      .flatMap((item) => {
        const text = contentFor(opened, item)?.text
        return text ? [{ text, author: item.author, at: item.at }] : []
      })
      .reverse()
    if (recent.length) {
      window.dispatchEvent(
        new CustomEvent("solomon:messages", {
          detail: { caseId: scope.caseId, clientId: scope.clientId ?? null, items: recent },
        }),
      )
    }
  }, [chat, scope.caseId, scope.clientId, items, opened])
  useEffect(() => {
    const root = viewport.current
    if (!chat || !root) return
    const pending = new Set(
      items
        .filter((item) => item.authorId !== userId && item.status !== 2 && contentFor(opened, item))
        .map((item) => item.id),
    )
    if (!pending.size) return
    const ack = (ids: string[], read: boolean) => {
      for (let i = 0; i < ids.length; i += 100) {
        void post(`${base}/receipts`, { caseId: scope.caseId, ids: ids.slice(i, i + 100), read }).catch(
          () => {},
        )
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
      items.filter((item) => !item.status && pending.has(item.id)).map((item) => item.id),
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

function Entry({
  item,
  content,
  own,
  chat,
  retry,
}: {
  item: Item
  content: Content | null | undefined
  own: boolean
  chat: boolean
  retry: (id: string) => void
}) {
  const t = useTranslations("materials")
  const locale = useLocale()
  const [busy, setBusy] = useState(false)
  const attachment = content?.file
  const status = item.status === 2 ? t("read") : item.status === 1 ? t("delivered") : t("sent")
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
        chat ? "w-fit max-w-[92%] rounded-2xl px-4 py-3 sm:max-w-[80%]" : "py-4 first:pt-0 last:pb-0",
        chat && (own ? "ml-auto rounded-br-sm bg-secondary" : "rounded-bl-sm border bg-card"),
      )}
    >
      <header className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <strong className="text-sm font-semibold text-primary">{own ? t("you") : item.author}</strong>
        <time dateTime={item.at} className="text-xs tabular-nums text-muted-foreground">
          {new Date(item.at).toLocaleString(locale, {
            dateStyle: "short",
            timeStyle: "short",
            timeZone: "Europe/Kyiv",
          })}
        </time>
      </header>
      {content === undefined ? (
        <Skeleton className="my-2 h-5 w-32 max-w-full" />
      ) : !content ? (
        <p className="flex items-start gap-2 text-sm text-destructive">
          <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t("locked")}
          <Button size="sm" variant="outline" onClick={() => retry(item.id)}>
            {t("retry")}
          </Button>
        </p>
      ) : (
        <>
          {content.text && <p className="whitespace-pre-wrap">{content.text}</p>}
          {attachment && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={save}
              className="mt-2 flex w-full max-w-full justify-start text-left sm:w-fit"
            >
              <FileLock2 aria-hidden="true" />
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
      {own && chat && (
        <p className="mt-1 flex items-center justify-end gap-1 text-xs text-muted-foreground">
          {item.status ? (
            <CheckCheck className="size-4" aria-hidden="true" />
          ) : (
            <Check className="size-4" aria-hidden="true" />
          )}
          {status}
        </p>
      )}
    </article>
  )
}

export function Feed({ scope, onDenied }: { scope: Scope; onDenied: (error: unknown) => void }) {
  const actor = useActor()
  const t = useTranslations("materials")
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
      className="mx-auto flex"
      variant="outline"
      size="sm"
      disabled={stream.isFetchingNextPage}
      onClick={() => void stream.fetchNextPage()}
    >
      {stream.isFetchNextPageError ? t("retry") : stream.isFetchingNextPage ? t("loading") : t("more")}
    </Button>
  )
  return (
    <>
      {warning}
      <div
        ref={viewport}
        className={cn(
          "overflow-auto p-3 sm:p-4",
          chat ? "h-[clamp(14rem,45dvh,38rem)] space-y-3 bg-muted/50" : "max-h-[65dvh] divide-y",
        )}
      >
        {chat && more}
        {stream.isPending ? (
          <Skeleton className="h-24" />
        ) : !items.length ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-3 py-10 text-center">
            <Icon className="size-7 text-muted-foreground" aria-hidden="true" />
            <p className="font-semibold text-primary">{t(`empty.${scope.kind}`)}</p>
            <p className="max-w-sm text-sm text-muted-foreground">{t(`hint.${scope.kind}`)}</p>
          </div>
        ) : (
          (chat ? items.toReversed() : items).map((item) => (
            <Entry
              key={item.id}
              item={item}
              content={contentFor(opened, item)}
              own={actor.id === item.authorId}
              chat={chat}
              retry={retry}
            />
          ))
        )}
        {!chat && more}
      </div>
    </>
  )
}

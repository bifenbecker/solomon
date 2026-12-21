"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react"
import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { ArrowUpRight, FolderOpen, MessagesSquare, Search } from "lucide-react"
import { useTranslations } from "next-intl"
import type { CaseItem } from "@/entities/case"
import { api } from "@/shared/api"
import { cn } from "@/shared/lib/utils"
import { useActor } from "@/shared/session"
import {
  Button,
  buttonVariants,
  Card,
  Input,
  ListSkeleton,
  SelectField,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui"
import { ChatBack, Materials } from "@/widgets/materials"
import { useChatViewport } from "@/widgets/shell"

type Props = { mode: "chat" | "documents"; caseId?: string; clientId?: string }
type Cases = { items: CaseItem[]; nextCursor: string | null }

const desktop = typeof window !== "undefined" ? window.matchMedia("(min-width: 48rem)") : undefined

function watchLayout(change: () => void) {
  desktop?.addEventListener("change", change)
  return () => desktop?.removeEventListener("change", change)
}

export function useChatLayout(chat: boolean, caseId?: string) {
  useChatViewport(chat ? (caseId ? "thread" : "list") : undefined)
  return useSyncExternalStore(
    watchLayout,
    () => chat && !caseId && !desktop?.matches,
    () => chat && !caseId,
  )
}

export function ChatList({
  items,
  selectedId,
  more,
}: {
  items: Pick<CaseItem, "id" | "number" | "court">[]
  selectedId?: string
  more?: ReactNode
}) {
  const t = useTranslations("materials")
  const [query, setQuery] = useState("")
  const term = query.trim().toLowerCase()
  const matches = term
    ? items.filter(({ number, court }) => `${number} ${court}`.toLowerCase().includes(term))
    : items
  return (
    <Card className={cn("relative min-h-0 p-0", selectedId && "hidden md:block")}>
      <nav aria-label={t("title.chat")} className="absolute inset-0 flex flex-col">
        <div className="relative border-b p-3">
          <Search
            className="absolute top-1/2 left-6 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            autoComplete="off"
            spellCheck={false}
            className="rounded-full bg-muted pl-9"
            aria-label={t("searchCases")}
            placeholder={t("searchCases")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {matches.map((item) => (
            <Link
              key={item.id}
              href={`/chats?caseId=${encodeURIComponent(item.id)}`}
              onClick={item.id === selectedId ? (event) => event.preventDefault() : undefined}
              prefetch={false}
              scroll={false}
              aria-current={item.id === selectedId ? "page" : undefined}
              className="group flex items-center gap-3 rounded-lg px-2 py-3 hover:bg-muted aria-[current=page]:bg-secondary"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-primary group-aria-[current=page]:bg-primary group-aria-[current=page]:text-primary-foreground">
                <MessagesSquare className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <strong className="block text-sm font-semibold wrap-anywhere text-primary">
                  № {item.number}
                </strong>
                {item.court && (
                  <span className="mt-0.5 line-clamp-2 text-xs wrap-anywhere text-muted-foreground">
                    {item.court}
                  </span>
                )}
              </span>
            </Link>
          ))}
          {!matches.length && (
            <output className="block p-3 text-center text-sm text-muted-foreground">
              {t("noMatches")}
            </output>
          )}
          {more}
        </div>
      </nav>
    </Card>
  )
}

export function MaterialsPage({ mode, caseId, clientId }: Props) {
  const actor = useActor()
  const t = useTranslations("materials")
  const router = useRouter()
  const chat = mode === "chat"
  const listOnly = useChatLayout(chat, caseId)
  const cases = useInfiniteQuery({
    queryKey: ["cases", "materials", actor.id],
    queryFn: ({ pageParam, signal }) =>
      api<Cases>(`/api/cases?${new URLSearchParams({ cursor: pageParam, limit: "30" })}`, { signal }),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor,
  })
  const items =
    cases.isError && !cases.isFetchNextPageError
      ? []
      : (cases.data?.pages.flatMap((page) => page.items) ?? [])
  const current = caseId ? items.find((entry) => entry.id === caseId) : listOnly ? undefined : items[0]
  const linked = useQuery({
    queryKey: ["cases", "materials", actor.id, caseId],
    queryFn: ({ signal }) => api<CaseItem>(`/api/cases/${encodeURIComponent(caseId ?? "")}`, { signal }),
    enabled: !!caseId && !current && !cases.isPending,
  })
  const selected = current ?? (caseId && !linked.isError ? linked.data : undefined)
  const path = chat ? "/chats" : "/documents"
  const selectedId = selected?.id
  useEffect(() => {
    if (!caseId && selectedId)
      router.replace(`${path}?caseId=${encodeURIComponent(selectedId)}`, { scroll: false })
  }, [router, caseId, path, selectedId])
  const choices = !current && selected ? [selected, ...items] : items
  const pending = cases.isPending || (!current && caseId && linked.isPending)
  const more = cases.hasNextPage && (
    <Button
      variant="outline"
      className={chat ? "mx-auto flex" : undefined}
      disabled={cases.isFetchingNextPage}
      onClick={() => void cases.fetchNextPage()}
    >
      {cases.isFetchNextPageError
        ? t("retry")
        : cases.isFetchingNextPage
          ? t("loading")
          : t("moreCases")}
    </Button>
  )
  return (
    <div className={chat ? "flex min-h-0 flex-1 flex-col gap-3" : "space-y-4"}>
      <h1
        className={cn("text-2xl font-bold text-primary sm:text-3xl", chat && caseId && "max-md:sr-only")}
      >
        {t(`title.${mode}`)}
      </h1>
      {!chat && items.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <SelectField
            items={choices.map((entry) => ({
              value: entry.id,
              label: `№ ${entry.number}${entry.court ? ` · ${entry.court}` : ""}`,
            }))}
            value={selected?.id ?? null}
            onValueChange={(id) => router.push(`${path}?caseId=${encodeURIComponent(id)}`)}
          >
            <SelectTrigger aria-label={t("case")} className="min-w-0 flex-auto sm:max-w-md">
              <SelectValue placeholder={t("case")} />
            </SelectTrigger>
          </SelectField>
          {more}
        </div>
      )}
      {selected && !chat && (
        <Link
          href={`/cases/${selected.id}`}
          className={cn(buttonVariants({ variant: "link" }), "h-auto p-0 text-left")}
        >
          <FolderOpen aria-hidden="true" />
          <span className="wrap-anywhere">
            {t("openCase")} № {selected.number}
          </span>
          <ArrowUpRight aria-hidden="true" />
        </Link>
      )}
      <div
        className={cn(
          chat && "grid min-h-0 flex-1 grid-cols-1 grid-rows-1 overflow-hidden",
          chat && items.length > 0 && "md:grid-cols-[clamp(28%,14rem,40%)_minmax(0,1fr)] md:gap-4",
        )}
      >
        {chat && items.length > 0 && (
          <ChatList key={actor.id} items={choices} selectedId={caseId || selectedId} more={more} />
        )}
        {listOnly && items.length > 0 ? null : pending ? (
          <div>
            {chat && caseId && <ChatBack />}
            <ListSkeleton variant={mode} />
          </div>
        ) : selected ? (
          <Materials
            mode={mode}
            caseId={selected.id}
            caseNumber={chat ? selected.number : undefined}
            initialClientId={clientId}
          />
        ) : (
          <Card className="space-y-3 overflow-y-auto">
            {chat && caseId && <ChatBack />}
            <p>{caseId || cases.isError ? t("loadError") : t("noCases")}</p>
            {cases.isError && (
              <Button variant="outline" onClick={() => void cases.refetch()}>
                {t("retry")}
              </Button>
            )}
            <Link href="/cases" className={buttonVariants({ variant: "link" })}>
              {t("cases")}
            </Link>
          </Card>
        )}
      </div>
    </div>
  )
}

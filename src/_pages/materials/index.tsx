"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState, type ReactNode } from "react"
import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { ArrowUpRight, FolderOpen, MessagesSquare, Search } from "lucide-react"
import { useTranslations } from "next-intl"
import type { CaseItem } from "@/entities/case"
import { api } from "@/shared/api"
import { cn } from "@/shared/lib/utils"
import { useActor } from "@/shared/session"
import {
  Button,
  Card,
  Input,
  ListSkeleton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui"
import { Materials } from "@/widgets/materials"

type Props = { mode: "chat" | "documents"; caseId?: string; clientId?: string }
type Cases = { items: CaseItem[]; nextCursor: string | null }

function ChatList({
  items,
  selectedId,
  more,
}: {
  items: CaseItem[]
  selectedId?: string
  more: ReactNode
}) {
  const t = useTranslations("materials")
  const [query, setQuery] = useState("")
  const term = query.trim().toLowerCase()
  const matches = items.filter(({ number, court }) => `${number} ${court}`.toLowerCase().includes(term))
  return (
    <Card className="relative hidden min-h-64 p-0 @min-[43rem]:block">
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
            className="rounded-full bg-muted pl-9 text-sm"
            aria-label={t("searchCases")}
            placeholder={t("searchCases")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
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
  const current = caseId ? items.find((entry) => entry.id === caseId) : items[0]
  const linked = useQuery({
    queryKey: ["cases", "materials", actor.id, caseId],
    queryFn: ({ signal }) => api<CaseItem>(`/api/cases/${encodeURIComponent(caseId ?? "")}`, { signal }),
    enabled: !!caseId && !current && !cases.isPending,
  })
  const selected = current ?? (caseId && !linked.isError ? linked.data : undefined)
  const chat = mode === "chat"
  const path = chat ? "/chats" : "/documents"
  const selectedId = selected?.id
  useEffect(() => {
    if (!caseId && selectedId)
      router.replace(`${path}?caseId=${encodeURIComponent(selectedId)}`, { scroll: false })
  }, [router, caseId, path, selectedId])
  const choices = !current && selected ? [selected, ...items] : items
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
    <div className="@container space-y-4">
      <h1 className="text-2xl font-bold text-primary sm:text-3xl">{t(`title.${mode}`)}</h1>
      {items.length > 0 && (
        <div className={cn("flex flex-wrap items-center gap-2", chat && "@min-[43rem]:hidden")}>
          <Select
            value={selected?.id ?? ""}
            onValueChange={(id) => router.push(`${path}?caseId=${encodeURIComponent(id)}`)}
          >
            <SelectTrigger
              aria-label={t("case")}
              className={chat ? "flex-1 basis-44" : "min-w-0 flex-auto sm:max-w-md"}
            >
              <SelectValue placeholder={t("case")} />
            </SelectTrigger>
            <SelectContent>
              {choices.map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  № {entry.number}
                  {entry.court && ` · ${entry.court}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {more}
        </div>
      )}
      {selected && !chat && (
        <Button asChild variant="link" className="h-auto p-0 text-left">
          <Link href={`/cases/${selected.id}`}>
            <FolderOpen aria-hidden="true" />
            <span className="wrap-anywhere">
              {t("openCase")} № {selected.number}
            </span>
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </Button>
      )}
      <div
        className={cn(
          chat &&
            items.length > 0 &&
            "grid gap-4 @min-[43rem]:grid-cols-[minmax(15rem,28%)_minmax(0,1fr)]",
        )}
      >
        {chat && items.length > 0 && (
          <ChatList key={actor.id} items={choices} selectedId={selectedId} more={more} />
        )}
        {cases.isPending || (!current && caseId && linked.isPending) ? (
          <ListSkeleton variant={mode} />
        ) : selected ? (
          <Materials
            mode={mode}
            caseId={selected.id}
            caseNumber={chat ? selected.number : undefined}
            initialClientId={clientId}
          />
        ) : (
          <Card className="space-y-3">
            <p>{caseId || cases.isError ? t("loadError") : t("noCases")}</p>
            {cases.isError && (
              <Button variant="outline" onClick={() => void cases.refetch()}>
                {t("retry")}
              </Button>
            )}
            <Button asChild variant="link">
              <Link href="/cases">{t("cases")}</Link>
            </Button>
          </Card>
        )}
      </div>
    </div>
  )
}

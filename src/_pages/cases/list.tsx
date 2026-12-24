"use client"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import Link from "next/link"
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query"
import type { VirtualItem } from "@tanstack/react-virtual"
import { useTranslations } from "next-intl"
import { FolderOpen, MailPlus, Plus, Search, X } from "lucide-react"
import { useActor } from "@/shared/session"
import { api } from "@/shared/api"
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
import { useCaseOptions } from "@/widgets/cases/filters"
import type { CaseItem } from "@/entities/case"
import { partySummary, type PartyData } from "@/entities/case/parties"
import { isNumber, usePartySearch } from "@/features/cases"
import {
  CaseFilters,
  CaseRows,
  CourtSuggestions,
  Invitations,
  LoadError,
  resetFilters,
  type Filters,
} from "@/widgets/cases"
import "./list.css"

type Scope = "active" | "archive" | "trash"
type View = {
  text: string
  scope: Scope
  sort: string
  filters: Filters
  offset: number
  visited?: string
  measurements?: VirtualItem[]
}
type Page = { items: CaseItem[]; nextCursor: string | null; total?: number }

function createSummarizer(t: Parameters<typeof partySummary>[1]) {
  const summaries = new WeakMap<PartyData, string>()
  return (parties: PartyData) => {
    const cached = summaries.get(parties)
    if (cached !== undefined) return cached
    const summary = partySummary(parties, t)
    summaries.set(parties, summary)
    return summary
  }
}

export function CasesPage({ initialNumber }: { initialNumber: string }) {
  const t = useTranslations("cases")
  const actor = useActor()
  const client = useQueryClient()
  const options = useCaseOptions()
  const [view, setView] = useState<View>(() => {
    const text =
      client.getQueryData<string>(["case-search"]) ?? (isNumber(initialNumber) ? initialNumber : "")
    const previous = client.getQueryData<View>(["case-view", actor.id])
    return previous && (!text || text === previous.text)
      ? previous
      : { text, scope: "active", sort: "next", filters: resetFilters, offset: 0 }
  })
  const { text, scope, sort, filters } = view
  const [search, setSearch] = useState(text.trim())
  useEffect(() => {
    client.removeQueries({ queryKey: ["case-search"] })
    client.removeQueries({ queryKey: ["case-view", actor.id] })
  }, [client, actor.id])
  useEffect(() => {
    const timeout = setTimeout(() => setSearch(text.trim()), 250)
    return () => clearTimeout(timeout)
  }, [text])
  function update(patch: Partial<View>) {
    setView((current) => ({
      ...current,
      ...patch,
      offset: 0,
      measurements: undefined,
      visited: undefined,
    }))
  }
  const normalized = search.replace(/^№\s*/u, "")
  const local = !!search && !isNumber(normalized)
  const query = new URLSearchParams({
    scope,
    sort,
    ...filters,
    q: local ? "" : normalized,
  }).toString()
  const result = useInfiniteQuery({
    queryKey: ["cases", "list", actor.id, query],
    queryFn: ({ pageParam, signal }) =>
      api<Page>(
        `/api/cases?${query}&limit=30${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
        { signal },
      ),
    initialPageParam: "",
    getNextPageParam: (page) => page.nextCursor,
  })
  const items = useMemo(() => {
    const indexed = new Map<string, CaseItem>()
    for (const page of result.data?.pages ?? []) {
      for (const item of page.items) indexed.set(item.id, item)
    }
    return [...indexed.values()]
  }, [result.data])
  const getParties = usePartySearch(items, local && !result.isRefetchError)
  const summarize = useMemo(() => createSummarizer(t), [t])
  function partyText(item: CaseItem) {
    const parties = getParties(item)
    return parties && summarize(parties)
  }
  const term = normalized.toLocaleLowerCase()
  const matches = local
    ? items.filter((item) =>
        [item.number, item.court, partyText(item)].some((value) =>
          value?.toLocaleLowerCase().includes(term),
        ),
      )
    : items
  const decrypting = local && items.some((item) => getParties(item) === undefined)
  const { hasNextPage, fetchNextPage, isFetching, isError } = result
  useEffect(() => {
    if (local && hasNextPage && !isFetching && !isError && !decrypting) void fetchNextPage()
  }, [local, hasNextPage, isFetching, isError, fetchNextPage, decrypting])
  const filtered = !!search || Object.values(filters).some(Boolean)
  const searching = text.trim() !== search || decrypting || (local && hasNextPage && !isError)
  const total = local ? undefined : result.data?.pages[0]?.total
  return (
    <CaseList
      view={view}
      update={update}
      count={total ?? matches.length}
      online={{ filters, scope, options, searching, isFetching, term: local ? term : "" }}
    >
      {scope === "trash" && <p className="text-sm text-muted-foreground">{t("trashHelp")}</p>}
      {local && items.some((item) => getParties(item) === null) && (
        <output className="block text-sm text-warning">{t("partialSearch")}</output>
      )}
      {isError && (!result.isFetchNextPageError || !matches.length) ? (
        <LoadError retry={() => (result.isFetchNextPageError ? fetchNextPage() : result.refetch())} />
      ) : result.isPending || ((!matches.length || !!view.offset) && searching) ? (
        <ListSkeleton variant="cases" />
      ) : !matches.length ? (
        <EmptyCases
          title={filtered ? t("noMatches") : t(`empty.${scope}`)}
          filtered={filtered}
          scope={scope}
          onReset={() => update({ filters: resetFilters, text: "" })}
        />
      ) : (
        <CaseRows
          key={`${query}:${term}`}
          visited={view.visited}
          items={matches}
          total={total}
          updated={sort === "updated"}
          initialOffset={view.offset}
          measurements={view.measurements}
          onVisit={(offset, measurements, visited) =>
            client.setQueryData(["case-view", actor.id], { ...view, offset, measurements, visited })
          }
          hasMore={hasNextPage}
          loading={isFetching}
          failed={result.isFetchNextPageError}
          onMore={() => {
            void fetchNextPage({ cancelRefetch: false })
          }}
          partyText={partyText}
        />
      )}
    </CaseList>
  )
}

export function CaseList({
  view: { text, sort },
  update,
  count,
  online,
  children,
}: {
  view: Pick<View, "text" | "sort">
  update: (patch: Partial<View>) => void
  count: number
  online?: {
    filters: Filters
    scope: Scope
    options: ReturnType<typeof useCaseOptions>
    searching: boolean
    isFetching: boolean
    term: string
  }
  children: ReactNode
}) {
  const t = useTranslations("cases")
  const actor = useActor()
  const { filters, scope, searching, isFetching, term } = online ?? {}
  const placeholder = t(online && actor.lawyer ? "search" : "clientSearch")
  const sorting = (
    <SelectField
      items={["next", "updated", "number"].map((value) => ({
        value,
        label: t(`sortBy.${value}`),
      }))}
      value={sort}
      onValueChange={(sort) => update({ sort })}
    >
      <SelectTrigger
        aria-label={t("sort")}
        className="w-auto max-w-[65%] justify-self-end border-border px-2 text-[15px] font-medium text-primary"
      >
        <SelectValue />
      </SelectTrigger>
    </SelectField>
  )
  return (
    <section
      data-case-list
      className="@container mx-auto grid w-full max-w-[736px] grid-cols-1 gap-4 pb-12 text-primary max-[540px]:gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1
          tabIndex={-1}
          className="font-heading text-[32px] leading-tight font-semibold max-[800px]:text-[26px]"
        >
          {t("title")}
        </h1>
        {online && (
          <div className="flex flex-wrap gap-2">
            <a
              aria-label={t("code")}
              title={t("code")}
              className={buttonVariants({ variant: "outline", size: "icon" })}
              href="/invite"
            >
              <MailPlus />
            </a>
            {actor.lawyer && (
              <Link
                href="/cases/new"
                className={buttonVariants({
                  className:
                    "bg-primary text-primary-foreground inset-ring-0 hover:bg-primary/90 active:bg-primary @max-xl:px-2",
                })}
              >
                <Plus />
                {t("listUi.new")}
              </Link>
            )}
          </div>
        )}
      </div>
      {online && <Invitations />}
      <div className="relative min-w-0">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={text}
          autoComplete="off"
          spellCheck={false}
          aria-label={placeholder}
          placeholder={placeholder}
          className="px-10 [&::-webkit-search-cancel-button]:hidden"
          onChange={(event) => update({ text: event.target.value })}
        />
        {text && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-1/2 right-0 -translate-y-1/2"
            aria-label={t("clear")}
            onClick={() => update({ text: "" })}
          >
            <X />
          </Button>
        )}
      </div>
      {filters && term && term.length >= 3 && !filters.court && scope !== "trash" && (
        <CourtSuggestions
          term={term}
          onSelect={(court) => update({ text: "", filters: { ...filters, court } })}
        />
      )}
      {online && (
        <fieldset
          className="flex min-w-0 justify-between gap-1 overflow-x-auto border-b"
          aria-label={t("scope")}
        >
          {(["active", "archive", "trash"] as const).map((key) =>
            key === "trash" && !actor.lawyer ? null : (
              <button
                type="button"
                key={key}
                aria-pressed={key === scope}
                onClick={() => {
                  if (key !== scope) update({ scope: key, filters: resetFilters, text: "" })
                }}
                className="min-h-11 shrink-0 border-b-[3px] border-transparent px-1 text-[clamp(13px,3.8vw,16px)] font-medium text-muted-foreground hover:bg-muted focus-visible:-outline-offset-3 aria-pressed:border-accent aria-pressed:text-primary"
              >
                {t(`scopeName.${key}`)} {online.options.data?.counts?.[key]}
              </button>
            ),
          )}
        </fieldset>
      )}
      {online ? (
        <CaseFilters
          key={scope}
          options={online.options}
          value={online.filters}
          onChange={(filters) => update({ filters })}
        >
          {sorting}
        </CaseFilters>
      ) : (
        sorting
      )}
      <output className="text-sm text-muted-foreground">
        {t("listUi.found", { count })} {searching ? t("searching") : isFetching ? t("loading") : null}
      </output>
      {children}
    </section>
  )
}

export function EmptyCases({
  title,
  filtered,
  scope,
  onReset,
}: {
  title: string
  filtered?: boolean
  scope?: Scope
  onReset?: () => void
}) {
  const t = useTranslations("cases")
  const actor = useActor()
  return (
    <Card className="flex flex-col items-center gap-3 py-12 text-center">
      <span className="rounded-full bg-secondary p-4 text-primary">
        <FolderOpen className="size-7" />
      </span>
      <h2 className="font-heading text-xl font-semibold text-primary">{title}</h2>
      {filtered && onReset && (
        <Button variant="outline" onClick={onReset}>
          {t("listUi.clearAll")}
        </Button>
      )}
      {scope && (
        <p className="max-w-sm text-sm text-muted-foreground">
          {filtered
            ? t("noMatchesHelp")
            : scope === "active"
              ? t(actor.lawyer ? "emptyHelp" : "clientEmpty")
              : t(`emptyHelpScope.${scope}`)}
        </p>
      )}
      {!filtered &&
        scope === "active" &&
        (actor.lawyer ? (
          <Link className={buttonVariants({ variant: "outline" })} href="/cases/new">
            {t("add")}
          </Link>
        ) : (
          <a className={buttonVariants({ variant: "outline" })} href="/invite">
            {t("code")}
          </a>
        ))}
    </Card>
  )
}

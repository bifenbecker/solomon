"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { defaultRangeExtractor, useVirtualizer, type VirtualItem } from "@tanstack/react-virtual"
import { useTranslations } from "next-intl"
import Link from "next/link"
import { ArrowUp, ChevronRight, LockKeyhole, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import type { CaseItem } from "@/entities/case"
import { parseParties, partySummary } from "@/entities/case/parties"
import { useChangeCase, useParties } from "@/features/cases"
import { Button } from "@/shared/ui"
import { CaseTime, LoadError } from "./common"

function Row({
  item,
  onVisit,
  text,
  updated,
  onFocusChange,
}: {
  item: CaseItem
  onVisit: () => void
  text?: string | null
  updated?: boolean
  onFocusChange: (id: string) => void
}) {
  const t = useTranslations("cases")
  const recover = useChangeCase(item.id)
  const decrypted = useParties({
    id: item.id,
    parties: text === undefined && !item.deletedAt ? item.parties : null,
  })
  const parsed = useMemo(() => decrypted && parseParties(decrypted), [decrypted])
  const parties = text !== undefined ? text : parsed && partySummary(parsed, t)
  const deadline =
    item.nextDeadline &&
    (!item.nextHearing || Date.parse(item.nextDeadline) <= Date.parse(item.nextHearing))
  const date = deadline ? item.nextDeadline : item.nextHearing
  const focusProps = { onFocus: () => onFocusChange(item.id), onBlur: () => onFocusChange("") }
  const summary = (
    <span className="grid min-w-0 flex-1 gap-[3px] [&>*]:truncate">
      <strong className="text-[17px] font-semibold">№ {item.number}</strong>
      <small className="text-sm text-muted-foreground">{item.court || t("noCourt")}</small>
      {item.role === "client" ? (
        <span className="text-sm text-muted-foreground">{item.leadName}</span>
      ) : item.parties && !item.deletedAt ? (
        <span>
          {parties === null ? (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <LockKeyhole className="size-3.5" />
              {t("locked")}
            </span>
          ) : (
            (parties?.replaceAll("\n", " · ") ?? t("opening"))
          )}
        </span>
      ) : null}
      {!item.archivedAt && !item.deletedAt && date && (
        <span
          className={`mt-[3px] text-sm font-medium before:mr-[7px] before:inline-block before:size-[7px] before:rounded-full before:bg-current ${deadline ? "text-warning" : "text-success"}`}
        >
          <CaseTime date={date} /> · {t(deadline ? "deadline" : "hearing")}
        </span>
      )}
      {updated && (
        <small className="text-sm text-muted-foreground">
          {t("listUi.updated")} <CaseTime date={item.updatedAt} dayOnly="local" />
        </small>
      )}
    </span>
  )
  if (item.deletedAt)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 wrap-anywhere max-sm:[&>span]:flex-none max-sm:[&>span]:w-full">
        {summary}
        <div className="text-sm text-muted-foreground">
          {t("deleted")} <CaseTime date={item.deletedAt} dayOnly="local" />
        </div>
        <Button
          {...focusProps}
          variant="outline"
          onClick={() => recover.mutate("restore", { onSuccess: () => toast.success(t("restored")) })}
          disabled={recover.isPending}
        >
          <RotateCcw />
          {t("restore")}
        </Button>
        {recover.isError && (
          <p role="alert" className="w-full text-sm text-destructive">
            {t("actionError")}
          </p>
        )}
      </div>
    )
  return (
    <Link
      {...focusProps}
      href={`/cases/${item.id}`}
      onClick={onVisit}
      prefetch={false}
      className="flex items-center gap-2 py-3.5 leading-[1.45] transition-colors hover:bg-muted focus-visible:-outline-offset-2"
    >
      {summary}
      <ChevronRight className="size-[18px] shrink-0" />
    </Link>
  )
}

type Online = {
  total?: number
  updated: boolean
  initialOffset: number
  measurements?: VirtualItem[]
  visited?: string
  onVisit: (offset: number, measurements: VirtualItem[], visited: string) => void
  hasMore: boolean
  loading: boolean
  failed: boolean
  onMore: () => void
  partyText: (item: CaseItem) => string | null | undefined
}

export function CaseRows(props: { items: CaseItem[] } & (Online | { offline: true })) {
  const { items } = props
  const {
    initialOffset,
    total,
    updated,
    visited,
    measurements,
    onVisit,
    hasMore,
    loading,
    failed,
    onMore,
    partyText,
  }: Partial<Online> = "offline" in props ? {} : props
  const t = useTranslations("cases")
  const list = useRef<HTMLUListElement>(null)
  const [margin, setMargin] = useState(0)
  useLayoutEffect(() => {
    const node = list.current!
    const scroll = node.closest<HTMLElement>("[data-workspace-scroll]")!
    const measure = () =>
      setMargin(node.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node.closest("[data-case-list]")!)
    return () => observer.disconnect()
  }, [])
  const [focus, setFocus] = useState("")
  const focusedIndex = focus ? items.findIndex((item) => item.id === focus) : -1
  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => list.current?.closest<HTMLElement>("[data-workspace-scroll]") ?? null,
    scrollMargin: margin,
    getItemKey: (index) => items[index].id,
    initialOffset,
    initialMeasurementsCache: measurements ?? [],
    estimateSize: () => 112,
    overscan: 5,
    rangeExtractor: (range) => {
      const indices = defaultRangeExtractor(range)
      if (focusedIndex >= 0 && !indices.includes(focusedIndex)) indices.push(focusedIndex)
      return indices.sort((a, b) => a - b)
    },
  })
  const visible = virtual.getVirtualItems()
  const restore = useRef(visited)
  useEffect(() => {
    virtual.scrollElement?.scrollTo(0, initialOffset ?? 0)
  }, [virtual, initialOffset])
  useEffect(() => {
    if (!restore.current || !visible.length) return
    const link = list.current?.querySelector<HTMLAnchorElement>(`a[href="/cases/${restore.current}"]`)
    if (link) {
      restore.current = undefined
      link.focus({ preventScroll: true })
    }
  }, [visible])
  const nearby = (virtual.range?.endIndex ?? -1) >= items.length - 3
  useEffect(() => {
    if (nearby && hasMore && !loading && !failed) onMore?.()
  }, [nearby, hasMore, loading, failed, onMore])
  return (
    <>
      <section aria-label={t("title")} className="rounded-2xl border bg-card px-4">
        <ul ref={list} className="relative" style={{ height: virtual.getTotalSize() }}>
          {visible.map((index) => {
            const item = items[index.index]
            return (
              <li
                key={item.id}
                data-index={index.index}
                ref={virtual.measureElement}
                style={{ transform: `translateY(${index.start - margin}px)` }}
                className={`absolute inset-x-0 top-0 ${index.index ? "border-t" : ""}`}
              >
                <Row
                  item={item}
                  updated={updated}
                  text={partyText?.(item)}
                  onFocusChange={setFocus}
                  onVisit={() =>
                    onVisit?.(virtual.scrollElement?.scrollTop ?? 0, virtual.takeSnapshot(), item.id)
                  }
                />
              </li>
            )
          })}
        </ul>
      </section>
      <div aria-live="polite" className="flex justify-center text-sm text-muted-foreground empty:hidden">
        {failed ? (
          <LoadError retry={onMore} />
        ) : hasMore ? (
          <Button variant="ghost" disabled={loading} onClick={onMore}>
            {t(loading ? "loading" : "more")}
            {!loading && total != null && ` · ${t("listUi.progress", { count: items.length, total })}`}
          </Button>
        ) : items.length > 30 ? (
          t("listUi.complete")
        ) : null}
      </div>
      {(virtual.scrollOffset ?? 0) >= 650 && (
        <Button
          variant="outline"
          className="fixed right-4 bottom-[calc(72px+env(safe-area-inset-bottom))] z-10 shadow-md"
          onClick={() => {
            virtual.scrollElement?.scrollTo(0, 0)
            list.current
              ?.closest("[data-case-list]")
              ?.querySelector("h1")
              ?.focus({ preventScroll: true })
          }}
        >
          <ArrowUp />
          {t("listUi.top")}
        </Button>
      )}
    </>
  )
}

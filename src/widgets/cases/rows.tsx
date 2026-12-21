"use client"

import { useEffect, useRef, useState } from "react"
import { defaultRangeExtractor, useVirtualizer, type VirtualItem } from "@tanstack/react-virtual"
import { useTranslations } from "next-intl"
import Link from "next/link"
import { ChevronRight, LockKeyhole, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import type { CaseItem } from "@/entities/case"
import { useChangeCase, useParties } from "@/features/cases"
import { Button } from "@/shared/ui"
import { CaseTime, LoadError, NextEvent } from "./common"

const row =
  "grid min-w-0 items-center gap-2 px-4 py-4 lg:grid-cols-[1.4fr_1.4fr_1fr_1.15fr_1rem] lg:gap-4 lg:px-5"

function Row({
  item,
  onVisit,
  text,
  onFocusChange,
}: {
  item: CaseItem
  onVisit: () => void
  text?: string | null
  onFocusChange: (id: string) => void
}) {
  const t = useTranslations("cases")
  const recover = useChangeCase(item.id)
  const decrypted = useParties({
    id: item.id,
    parties: text === undefined && !item.deletedAt ? item.parties : null,
  })
  const parties = text === undefined ? decrypted : text
  const focusProps = { onFocus: () => onFocusChange(item.id), onBlur: () => onFocusChange("") }
  const summary = (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="font-semibold text-primary">№ {item.number}</span>
      {item.role === "client" ? (
        <span className="text-sm text-muted-foreground">{item.leadName}</span>
      ) : item.parties && !item.deletedAt ? (
        <span className="line-clamp-2 text-sm">
          {parties === null ? (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <LockKeyhole className="size-3.5" />
              {t("locked")}
            </span>
          ) : (
            (parties ?? t("opening"))
          )}
        </span>
      ) : (
        item.category && (
          <span className="line-clamp-2 text-sm text-muted-foreground">{item.category}</span>
        )
      )}
    </span>
  )
  if (item.deletedAt)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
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
      className={`${row} group relative wrap-anywhere transition-colors hover:bg-muted focus-visible:-outline-offset-2 max-lg:pr-9`}
    >
      {summary}
      <span className="line-clamp-3 text-sm text-muted-foreground lg:text-foreground">
        {item.court || t("noCourt")}
      </span>
      <span className="flex min-w-0 flex-col items-start gap-1 text-sm">
        {item.stage && <span className="line-clamp-2">{item.stage}</span>}
        <span className="line-clamp-1 text-xs text-muted-foreground">
          {[t(item.role), ...item.tags.map((tag) => `#${tag}`)].join(" · ")}
        </span>
      </span>
      <span className="max-lg:mt-1 max-lg:border-t max-lg:pt-3">
        <NextEvent item={item} />
      </span>
      <ChevronRight className="size-4 text-muted-foreground group-hover:text-primary max-lg:absolute max-lg:top-5 max-lg:right-3" />
    </Link>
  )
}

type Online = {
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
  const scroll = useRef<HTMLElement>(null)
  const [focus, setFocus] = useState("")
  const focusedIndex = focus ? items.findIndex((item) => item.id === focus) : -1
  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroll.current,
    getItemKey: (index) => items[index].id,
    initialOffset,
    initialMeasurementsCache: measurements ?? [],
    estimateSize: () => (window.matchMedia("(min-width: 1024px)").matches ? 92 : 182),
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
    if (!restore.current || !visible.length) return
    const link = scroll.current?.querySelector<HTMLAnchorElement>(`a[href="/cases/${restore.current}"]`)
    if (link) {
      restore.current = undefined
      link.focus({ preventScroll: true })
    }
  }, [visible])
  const nearby = (virtual.range?.endIndex ?? -1) >= items.length - 5
  useEffect(() => {
    if (nearby && hasMore && !loading && !failed) onMore?.()
  }, [nearby, hasMore, loading, failed, onMore])
  return (
    <div className="min-w-0 lg:overflow-hidden lg:rounded-xl lg:border lg:bg-card">
      {!items[0]?.deletedAt && (
        <div
          className={`${row} hidden border-b bg-muted py-3 text-xs font-medium text-muted-foreground lg:grid`}
        >
          <span>{t("case")}</span>
          <span>{t("court")}</span>
          <span>{t("stageRole")}</span>
          <span>{t("upcoming")}</span>
        </div>
      )}
      <section
        ref={scroll}
        aria-label={t("title")}
        className="max-h-[max(20rem,calc(100dvh-24rem))] overflow-y-auto lg:max-h-[max(20rem,calc(100dvh-19rem))]"
      >
        <ul className="relative" style={{ height: virtual.getTotalSize() }}>
          {visible.map((index) => {
            const item = items[index.index]
            return (
              <li
                key={item.id}
                data-index={index.index}
                ref={virtual.measureElement}
                style={{ transform: `translateY(${index.start}px)` }}
                className="absolute inset-x-0 top-0 pb-2 lg:border-b lg:pb-0 lg:last:border-0"
              >
                <div className="bg-card max-lg:rounded-xl max-lg:border">
                  <Row
                    item={item}
                    text={partyText?.(item)}
                    onFocusChange={setFocus}
                    onVisit={() =>
                      onVisit?.(scroll.current?.scrollTop ?? 0, virtual.takeSnapshot(), item.id)
                    }
                  />
                </div>
              </li>
            )
          })}
        </ul>
        {failed ? (
          <LoadError retry={onMore} />
        ) : (
          hasMore && (
            <div className="flex justify-center p-2">
              <Button variant="outline" disabled={loading} onClick={onMore}>
                {t(loading ? "loading" : "more")}
              </Button>
            </div>
          )
        )}
      </section>
    </div>
  )
}

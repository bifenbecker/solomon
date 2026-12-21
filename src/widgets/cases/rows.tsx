"use client"

import { useEffect, useRef, useState } from "react"
import {
  defaultRangeExtractor,
  measureElement,
  useVirtualizer,
  type VirtualItem,
} from "@tanstack/react-virtual"
import { useTranslations } from "next-intl"
import Link from "next/link"
import { ChevronRight, LockKeyhole, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import type { CaseItem } from "@/entities/case"
import { useChangeCase, useParties } from "@/features/cases"
import { Button } from "@/shared/ui"
import { CaseTime, LoadError, NextEvent } from "./common"

const row =
  "min-w-0 grid-cols-1 items-center gap-2 px-4 py-4 wrap-anywhere @3xl:grid-cols-[1.4fr_1.4fr_1fr_1.15fr_auto] @3xl:gap-4 @3xl:px-5"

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
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 wrap-anywhere">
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
      className={`${row} group relative grid transition-colors hover:bg-muted focus-visible:-outline-offset-2 @max-3xl:pr-9`}
    >
      {summary}
      <span className="line-clamp-3 text-sm text-muted-foreground @3xl:text-foreground">
        {item.court || t("noCourt")}
      </span>
      <span className="flex min-w-0 flex-col items-start gap-1 text-sm">
        {item.stage && <span className="line-clamp-2">{item.stage}</span>}
        <span className="line-clamp-1 text-xs text-muted-foreground">
          {[t(item.role), ...item.tags.map((tag) => `#${tag}`)].join(" · ")}
        </span>
      </span>
      <span className="@max-3xl:mt-1 @max-3xl:border-t @max-3xl:pt-3">
        <NextEvent item={item} />
      </span>
      <ChevronRight className="size-4 text-muted-foreground group-hover:text-primary @max-3xl:absolute @max-3xl:top-5 @max-3xl:right-3" />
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
  const [estimate, setEstimate] = useState(measurements?.[0]?.size ?? 0)
  const focusedIndex = focus ? items.findIndex((item) => item.id === focus) : -1
  const virtual = useVirtualizer({
    count: estimate ? items.length : Math.min(items.length, 1),
    getScrollElement: () => scroll.current,
    getItemKey: (index) => items[index].id,
    initialOffset,
    initialMeasurementsCache: measurements ?? [],
    estimateSize: () => estimate,
    measureElement: (node, entry, instance) => {
      const index = instance.indexFromElement(node)
      if (!entry && estimate && instance.targetWindow?.ResizeObserver)
        return instance.itemSizeCache.get(items[index].id) ?? estimate
      const height = measureElement(node, entry, instance)
      if (height && index === 0) setEstimate(height)
      return height
    },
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
    <div className="flex min-w-0 flex-1 flex-col @3xl:overflow-clip @3xl:rounded-xl @3xl:border @3xl:bg-card">
      {!items[0]?.deletedAt && (
        <div
          className={`${row} hidden shrink-0 border-b bg-muted py-3 text-xs font-medium text-muted-foreground @3xl:grid`}
        >
          <span>{t("case")}</span>
          <span>{t("court")}</span>
          <span>{t("stageRole")}</span>
          <span>{t("upcoming")}</span>
          <span className="size-4" />
        </div>
      )}
      <section
        ref={scroll}
        aria-label={t("title")}
        className="min-h-[35dvh] flex-1 overflow-y-auto [contain:size]"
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
                className="absolute inset-x-0 top-0 pb-2 @3xl:border-b @3xl:pb-0 @3xl:last:border-0"
              >
                <div className="bg-card @max-3xl:rounded-xl @max-3xl:border">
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

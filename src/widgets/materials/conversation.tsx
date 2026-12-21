"use client"

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import { ArrowDown, ChevronDown, ChevronUp } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button, Input } from "@/shared/ui"
import type { Content, Item } from "./model"

type Row = { item: Item; content: Content | null | undefined }
type Viewport = RefObject<HTMLElement | null>
export type Match = { id: string; start: number; end: number }

function sameMatch(match: Match, other?: Match) {
  return match.id === other?.id && match.start === other.start
}

export function MessageScroller({
  viewport,
  rows,
  active,
  query,
  closeSearch,
  children,
}: {
  viewport: Viewport
  rows: readonly unknown[]
  active?: Match
  query?: string
  closeSearch?: () => void
  children: ReactNode
}) {
  const t = useTranslations("materials")
  const anchor = useRef<{ element: HTMLElement; offset: number } | null>(null)
  const previous = useRef<{ active?: Match; query?: string }>({})
  const [away, setAway] = useState(false)
  useLayoutEffect(() => {
    const root = viewport.current
    if (!root) return
    const entries = root.querySelectorAll("article")
    const track = () => {
      const bottom = root.scrollHeight - root.clientHeight - root.scrollTop < 48
      setAway(!bottom)
      anchor.current = null
      if (bottom) return
      const top = root.getBoundingClientRect().top
      let start = 0
      let end = entries.length
      while (start < end) {
        const mid = Math.floor((start + end) / 2)
        if (entries[mid].getBoundingClientRect().bottom <= top) start = mid + 1
        else end = mid
      }
      const element = entries[start]
      if (element) anchor.current = { element, offset: element.getBoundingClientRect().top - top }
    }
    const restore = () => {
      const saved = anchor.current
      const mark =
        active &&
        (!sameMatch(active, previous.current.active) || query !== previous.current.query) &&
        root.querySelector("mark")
      previous.current = { active, query }
      if (mark) {
        root.scrollBy(
          0,
          mark.getBoundingClientRect().top -
            root.getBoundingClientRect().top +
            (mark.offsetHeight - root.clientHeight) / 2,
        )
      } else if (saved && root.contains(saved.element)) {
        root.scrollBy(
          0,
          saved.element.getBoundingClientRect().top - root.getBoundingClientRect().top - saved.offset,
        )
      } else {
        root.scrollTo(0, root.scrollHeight)
      }
      track()
    }
    restore()
    const observer = new ResizeObserver(restore)
    observer.observe(root)
    root.addEventListener("scroll", track)
    return () => {
      observer.disconnect()
      root.removeEventListener("scroll", track)
    }
  }, [viewport, rows, active, query])
  function latest() {
    const root = viewport.current
    if (!root) return
    anchor.current = null
    root.scrollTo({
      top: root.scrollHeight,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    })
  }
  return (
    <div className="relative min-h-0 flex-1 border-b bg-muted">
      <section
        ref={viewport}
        aria-label={t("messages")}
        className="absolute inset-0 overflow-y-auto overscroll-contain px-2.5 py-3 [overflow-anchor:none] focus-visible:-outline-offset-2 sm:px-5 sm:py-4"
      >
        {children}
      </section>
      {away && (
        <Button
          variant="outline"
          size="icon"
          className="absolute right-3 bottom-3 rounded-full shadow-panel"
          aria-label={t("latest")}
          title={t("latest")}
          onClick={() => {
            latest()
            if (closeSearch) closeSearch()
            else viewport.current?.focus({ preventScroll: true })
          }}
        >
          <ArrowDown className="size-5" aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}

export function Conversation({
  rows,
  viewport,
  query,
  search,
  more,
  children,
}: {
  rows: Row[]
  viewport: Viewport
  query?: string
  search: (value?: string) => void
  more: ReactNode
  children: (match?: Match) => ReactNode
}) {
  const t = useTranslations("materials")
  const input = useRef<HTMLInputElement>(null)
  const searching = query !== undefined
  const [selected, setSelected] = useState<Match>()
  const term = query?.trim()
  const matches = useMemo(() => {
    const results: Match[] = []
    if (!term) return results
    const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu")
    for (const { item, content } of rows) {
      if (!content?.text) continue
      for (const match of content.text.matchAll(pattern)) {
        results.push({ id: item.id, start: match.index, end: match.index + match[0].length })
      }
    }
    return results.reverse()
  }, [rows, term])
  const index = selected
    ? Math.max(
        matches.findIndex((match) => sameMatch(match, selected)),
        0,
      )
    : 0
  const active = matches[index]

  useEffect(() => {
    if (searching) input.current?.focus({ preventScroll: true })
  }, [searching])

  function move(step: number) {
    if (matches.length) setSelected(matches[(index + step + matches.length) % matches.length])
  }
  return (
    <>
      {searching && (
        <search aria-label={t("search")} className="space-y-1 border-b p-2 sm:px-4">
          <div className="flex items-center gap-1">
            <Input
              type="search"
              ref={input}
              className="flex-1 rounded-full"
              autoComplete="off"
              spellCheck={false}
              maxLength={256}
              aria-label={t("search")}
              placeholder={t("search")}
              value={query}
              onChange={(event) => {
                setSelected(undefined)
                search(event.target.value)
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === "Escape") {
                  event.preventDefault()
                  search()
                }
                if (event.key === "Enter") move(event.shiftKey ? -1 : 1)
              }}
            />
            <Button
              size="icon"
              className="rounded-full"
              variant="ghost"
              aria-label={t("previous")}
              title={t("previous")}
              disabled={matches.length < 2}
              onClick={() => move(1)}
            >
              <ChevronUp className="size-5" aria-hidden="true" />
            </Button>
            <Button
              size="icon"
              className="rounded-full"
              variant="ghost"
              aria-label={t("next")}
              title={t("next")}
              disabled={matches.length < 2}
              onClick={() => move(-1)}
            >
              <ChevronDown className="size-5" aria-hidden="true" />
            </Button>
          </div>
          <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
            <p className="min-w-0 flex-1">
              <output className="font-semibold text-primary">
                {term &&
                  (active ? t("results", { index: index + 1, count: matches.length }) : t("noMatches"))}
              </output>{" "}
              {t("searchScope")}
            </p>
            {more}
          </div>
        </search>
      )}
      <MessageScroller
        viewport={viewport}
        rows={rows}
        active={active}
        query={active ? query : undefined}
        closeSearch={searching ? search : undefined}
      >
        {!searching && more}
        {children(active)}
      </MessageScroller>
    </>
  )
}

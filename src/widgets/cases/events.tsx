"use client"

import { useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { format, isSameDay, isSameMonth, startOfToday } from "date-fns"
import { useLocale, useTranslations } from "next-intl"
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react"
import type { CaseItem } from "@/entities/case"
import { api } from "@/shared/api"
import {
  Button,
  buttonVariants,
  Card,
  Dialog,
  DialogContent,
  DialogTitle,
  ListSkeleton,
  SelectField,
  SelectTrigger,
  SelectValue,
  SheetContent,
} from "@/shared/ui"
import { Calendar } from "@/shared/ui/calendar"
import { CaseTime, LoadError } from "./common"

type CaseEvent = {
  id: string
  kind: "deadline" | "hearing"
  startsAt: string
  title: string
  court: string
  room: string
  source: "manual" | "registry" | "mcp"
}

const mobileScreen = () => window.matchMedia("(max-width: 800px)")

function subscribe(refresh: () => void) {
  const media = mobileScreen()
  media.addEventListener("change", refresh)
  return () => media.removeEventListener("change", refresh)
}

function EventDetails({
  item,
  event,
  openCalendar,
}: {
  item: CaseItem
  event: CaseEvent
  openCalendar?: () => void
}) {
  const t = useTranslations("cases")
  const court = event.court || item.court
  return (
    <div className="mb-3 space-y-4 rounded-xl bg-muted p-4">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2 text-sm wrap-anywhere [&_dt]:text-muted-foreground">
        {court && (
          <>
            <dt>{t("court")}</dt>
            <dd>{court}</dd>
          </>
        )}
        {event.room && (
          <>
            <dt>{t("room")}</dt>
            <dd>{event.room}</dd>
          </>
        )}
        <dt>{t("timelineUi.source")}</dt>
        <dd>
          {event.source === "registry"
            ? t("fromRegistry")
            : event.source === "mcp"
              ? "MCP"
              : t("timelineUi.manual")}
        </dd>
        <dt>{t("case")}</dt>
        <dd>№ {item.number}</dd>
      </dl>
      {openCalendar && (
        <Button variant="outline" onClick={openCalendar}>
          <CalendarDays />
          {t("timelineUi.inCalendar")}
        </Button>
      )}
    </div>
  )
}

export function CaseEvents({ item }: { item: CaseItem }) {
  const t = useTranslations("cases")
  const locale = useLocale()
  const mobile = useSyncExternalStore(
    subscribe,
    () => mobileScreen().matches,
    () => false,
  )
  const [year, setYear] = useState("")
  const [kind, setKind] = useState<"all" | CaseEvent["kind"]>("all")
  const [selected, setSelected] = useState<string>()
  const [month, setMonth] = useState<Date>()
  const [day, setDay] = useState<Date>()
  const today = startOfToday()
  const [center, setCenter] = useState(today.getFullYear())
  const params = new URLSearchParams({
    caseId: item.id,
    from: new Date(center - 1, 0, 1).toISOString(),
    to: new Date(center + 2, 0, 1).toISOString(),
  })
  const query = useQuery({
    queryKey: ["calendar", "case", item.id, "range", center],
    queryFn: ({ signal }) => api<{ items: CaseEvent[] }>(`/api/calendar?${params}`, { signal }),
  })
  const events = query.data?.items ?? []
  const canOpenCalendar = item.role !== "client" && !item.archivedAt
  const years = [center - 1, center, center + 1].map(String)
  const visible = events.filter(
    (event) =>
      (!year || new Date(event.startsAt).getFullYear() === Number(year)) &&
      (kind === "all" || event.kind === kind),
  )
  const active = visible.find((event) => event.id === selected)
  const dates = month
    ? events.map((event) => new Date(event.startsAt)).filter((date) => isSameMonth(date, month))
    : []
  const details = day
    ? events.filter((event) => isSameDay(new Date(event.startsAt), day))
    : active && !mobile
      ? [active]
      : []

  function showMonth(date: Date) {
    setMonth(date)
    setDay(undefined)
  }

  function moveYear(delta: number) {
    setCenter(center + delta)
    if (year) setYear(String(Number(year) + delta))
    setSelected(undefined)
  }

  function renderDetails(event: CaseEvent) {
    return (
      <EventDetails
        item={item}
        event={event}
        openCalendar={canOpenCalendar ? () => showMonth(new Date(event.startsAt)) : undefined}
      />
    )
  }

  function rows(past: boolean) {
    return visible
      .filter((event) => new Date(event.startsAt) < today === past)
      .map((event) => {
        const date = new Date(event.startsAt)
        const expanded = mobile && event.id === selected
        const Icon = expanded ? X : ChevronRight
        const source =
          event.source === "registry"
            ? t("fromRegistry")
            : event.source === "mcp"
              ? "MCP"
              : t("timelineUi.manual")
        return (
          <li key={event.id} className="relative scroll-my-3 not-first:border-t">
            <button
              type="button"
              className="relative flex w-full items-center gap-3 py-4 text-left hover:bg-muted/50"
              aria-expanded={mobile ? expanded : undefined}
              aria-haspopup={mobile ? undefined : "dialog"}
              onKeyDown={(e) => {
                if (expanded && e.key === "Escape") setSelected(undefined)
              }}
              onClick={(e) => {
                setSelected(expanded ? undefined : event.id)
                const row = e.currentTarget.parentElement
                if (mobile && !expanded)
                  requestAnimationFrame(() => row?.scrollIntoView({ block: "nearest" }))
              }}
            >
              <span className="absolute -left-[23px] size-3 rounded-full border-2 border-muted-foreground bg-card sm:-left-[31px]" />
              <span
                className={`grid w-14 shrink-0 rounded-xl py-1 text-center text-sm ${past ? "bg-muted text-muted-foreground" : "bg-accent text-accent-foreground"}`}
              >
                <b className="text-xl">{date.getDate()}</b>
                {date.toLocaleString(locale, { month: "short" })}
              </span>
              <span className="grid min-w-0 flex-1 gap-1 text-sm wrap-anywhere">
                <span className="text-base font-medium text-primary">
                  {t(event.kind)} ·{" "}
                  <time dateTime={event.startsAt}>
                    {date.toLocaleTimeString(locale, { timeStyle: "short" })}
                  </time>
                </span>
                {event.title && <span>{event.title}</span>}
                {!expanded && (
                  <span>
                    {[event.court || item.court, event.room && `${t("room")} ${event.room}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
                <span className="text-muted-foreground">
                  {!expanded && `${source} · `}
                  {date.getFullYear()}
                </span>
              </span>
              <Icon className="size-5 shrink-0 text-muted-foreground" />
            </button>
            {expanded && renderDetails(event)}
          </li>
        )
      })
  }

  return (
    <Card className="space-y-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        {item.role !== "client" && (
          <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
            {(["all", "hearing", "deadline"] as const).map((value) => (
              <Button
                className="px-2 sm:px-3"
                key={value}
                variant={value === kind ? "default" : "ghost"}
                aria-pressed={value === kind}
                onClick={() => {
                  setKind(value)
                  setSelected(undefined)
                }}
              >
                {value === "all"
                  ? t("all")
                  : t(value === "hearing" ? "timelineUi.hearings" : "timelineUi.deadlines")}
              </Button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" aria-label={t("previous")} onClick={() => moveYear(-1)}>
            <ChevronLeft />
          </Button>
          <SelectField
            items={[
              { value: "", label: `${center - 1}–${center + 1}` },
              ...years.map((value) => ({ value, label: value })),
            ]}
            value={year}
            onValueChange={(value) => {
              setYear(value)
              setSelected(undefined)
            }}
          >
            <SelectTrigger aria-label={t("timelineUi.period")} className="w-auto">
              <SelectValue />
            </SelectTrigger>
          </SelectField>
          <Button size="icon" variant="ghost" aria-label={t("next")} onClick={() => moveYear(1)}>
            <ChevronRight />
          </Button>
        </div>
        {canOpenCalendar && (
          <Button
            className="ml-auto max-sm:size-11 max-sm:p-0"
            variant="outline"
            aria-label={t("timelineUi.calendar")}
            onClick={() =>
              showMonth(
                Number(year || center) !== today.getFullYear()
                  ? new Date(Number(year || center), 0, 1)
                  : today,
              )
            }
          >
            <CalendarDays />
            <span className="hidden sm:inline">{t("timelineUi.calendar")}</span>
          </Button>
        )}
      </div>
      <div aria-live="polite">
        {query.isError ? (
          <LoadError retry={() => query.refetch()} />
        ) : !query.data ? (
          <ListSkeleton variant="calendar" />
        ) : !visible.length ? (
          <div className="space-y-2 rounded-xl bg-muted p-4">
            <h3 className="font-semibold text-primary">
              {t(events.length ? "timelineUi.noMatches" : "timelineUi.empty")}
            </h3>
            {events.length ? (
              <Button
                variant="outline"
                onClick={() => {
                  setYear("")
                  setKind("all")
                }}
              >
                {t("timelineUi.reset")}
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t(item.role === "client" ? "timelineUi.clientHint" : "timelineUi.hint")}
              </p>
            )}
          </div>
        ) : (
          <ol className="ml-1.5 border-l-2 pl-4 sm:ml-3 sm:pl-6">
            {rows(true)}
            {(year
              ? Number(year) === today.getFullYear()
              : years.includes(String(today.getFullYear()))) && (
              <li className="relative flex items-center py-3 text-sm text-success">
                <span className="absolute -left-[23px] size-3 rounded-full border-2 border-success bg-accent sm:-left-[31px]" />
                {t("timelineUi.today")} · {today.toLocaleDateString(locale, { dateStyle: "long" })}
              </li>
            )}
            {rows(false)}
          </ol>
        )}
      </div>
      <Dialog
        open={!!month && canOpenCalendar}
        onOpenChange={(open) => {
          if (!open) setMonth(undefined)
        }}
      >
        <DialogContent>
          <DialogTitle className="pr-9">{t("timelineUi.caseCalendar")}</DialogTitle>
          <Calendar
            mode="single"
            startMonth={new Date(center - 1, 0, 1)}
            endMonth={new Date(center + 1, 11, 1)}
            month={month}
            onMonthChange={setMonth}
            showOutsideDays={false}
            modifiers={{ scheduled: dates }}
            modifiersClassNames={{
              scheduled:
                "[&>button]:bg-accent [&>button]:text-accent-foreground [&>button]:border [&>button]:border-accent-border",
            }}
            disabled={(date) => !dates.some((value) => isSameDay(value, date))}
            onSelect={(date) => {
              if (date) {
                setDay(date)
                setMonth(undefined)
              }
            }}
          />
          <p className="text-sm text-muted-foreground">
            {t(dates.length ? "timelineUi.choose" : "timelineUi.noMonth")}
          </p>
          {month && (
            <Link
              href={`/calendar?caseId=${encodeURIComponent(item.id)}&date=${format(month, "yyyy-MM-dd")}`}
              className={buttonVariants({ variant: "outline" })}
            >
              <CalendarDays />
              {t("calendar")}
            </Link>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!month && details.length > 0}
        onOpenChange={(open) => {
          if (!open) {
            setDay(undefined)
            setSelected(undefined)
          }
        }}
      >
        <SheetContent className="sm:rounded-l-2xl">
          <DialogTitle className="pr-9">
            {details.length === 1
              ? t(details[0].kind)
              : day?.toLocaleDateString(locale, { dateStyle: "long" })}
          </DialogTitle>
          {details.map((event) => (
            <div key={event.id} className="space-y-3">
              {details.length > 1 && <h3 className="font-semibold">{t(event.kind)}</h3>}
              {event.title && <p className="wrap-anywhere">{event.title}</p>}
              <div className="flex items-center gap-2">
                <CalendarDays className="size-5" />
                <CaseTime date={event.startsAt} />
              </div>
              {renderDetails(event)}
            </div>
          ))}
        </SheetContent>
      </Dialog>
    </Card>
  )
}

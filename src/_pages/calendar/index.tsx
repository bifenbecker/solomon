"use client"

import { useEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { addDays, addMonths, format, startOfMonth } from "date-fns"
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Eye,
  Landmark,
  LockKeyhole,
  Pencil,
  Plus,
} from "lucide-react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { api } from "@/shared/api"
import { useActor } from "@/shared/session"
import { Badge, Button, Card, ListSkeleton, Skeleton } from "@/shared/ui"
import { Calendar } from "@/shared/ui/calendar"
import { dayKey, kyiv, possibleTimes, zone, type CalendarEvent } from "./model"
import { EventDialog } from "./event-dialog"

type Edit = { trigger: HTMLButtonElement; event?: CalendarEvent; title?: string }

function Appointment({ event, onEdit }: { event: CalendarEvent; onEdit: (edit: Edit) => void }) {
  const t = useTranslations("calendar")
  const [decryptedTitle, setTitle] = useState<string | null>()
  const title = event.userId ? decryptedTitle : null
  useEffect(() => {
    if (event.kind !== "personal" || !event.userId) return
    let active = true
    const author = event.userId
    import("@/shared/crypto")
      .then(({ open }) => open(event.title, `calendar:${event.id}`, author))
      .then(
        (value) => {
          if (active) setTitle(value)
        },
        () => {
          if (active) setTitle(null)
        },
      )
    return () => {
      active = false
    }
  }, [event])
  const Icon = { hearing: Landmark, deadline: Clock3, personal: LockKeyhole }[event.kind]
  const locked = event.kind === "personal" && title === null
  return (
    <li className="flex items-start gap-3 py-4">
      <time dateTime={event.startsAt} className="font-semibold tabular-nums text-primary">
        {format(kyiv(event.startsAt), "HH:mm")}
      </time>
      <div className="min-w-0 flex-1 space-y-1.5 wrap-anywhere">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={event.kind === "deadline" ? "warning" : "secondary"}>
            <Icon aria-hidden="true" />
            {t(event.kind)}
          </Badge>
          {event.source !== "manual" && <Badge variant="outline">{t(event.source)}</Badge>}
        </div>
        {event.kind === "personal" &&
          (title === undefined ? (
            <Skeleton className="h-5 w-32 max-w-full" />
          ) : (
            <p className="font-medium">{title ?? t("locked")}</p>
          ))}
        {event.caseId && (
          <Link
            href={`/cases/${encodeURIComponent(event.caseId)}`}
            className="block w-fit font-semibold text-primary underline-offset-4 hover:underline"
          >
            {t("caseNumber", { number: event.caseNumber ?? "" })}
          </Link>
        )}
        {(event.court || event.room) && (
          <p className="text-sm text-muted-foreground">
            {[event.court, event.room && t("roomNumber", { room: event.room })]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        {event.reminders.length > 0 && (
          <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
            <Bell className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{event.reminders.map((value) => t(`before${value}`)).join(", ")}</span>
          </p>
        )}
      </div>
      {event.editable && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={t(locked ? "viewPersonal" : "edit")}
          disabled={event.kind === "personal" && title === undefined}
          onClick={(e) => onEdit({ trigger: e.currentTarget, event, title: title ?? undefined })}
        >
          {locked ? <Eye aria-hidden="true" /> : <Pencil aria-hidden="true" />}
        </Button>
      )}
    </li>
  )
}

export function CalendarPage({ initialDate, caseId }: { initialDate?: string; caseId?: string }) {
  const t = useTranslations("calendar")
  const locale = useLocale()
  const actor = useActor()
  const [date, setDate] = useState<Date>(
    () => possibleTimes(initialDate ?? "", "12:00")[0] ?? kyiv(new Date()),
  )
  const [view, setView] = useState("day")
  const [editor, setEdit] = useState<Edit | "unavailable">()
  const listHeading = useRef<HTMLHeadingElement>(null)
  const edit = editor === "unavailable" ? undefined : editor
  const month = startOfMonth(date)
  const from = month.toISOString()
  const to = addMonths(month, 1).toISOString()
  const events = useQuery({
    queryKey: ["calendar", actor.id, from, to],
    queryFn: ({ signal }) =>
      api<{ items: CalendarEvent[] }>(`/api/calendar?${new URLSearchParams({ from, to })}`, { signal }),
  })
  const accessDenied = ["unauthorized", "device_required", "forbidden", "not_found"].includes(
    events.error?.message ?? "",
  )
  const editingId = edit?.event?.id
  const editRevoked =
    editingId &&
    events.isSuccess &&
    !events.data.items.some((item) => item.id === editingId && item.editable)
  if (edit && (accessDenied || editRevoked)) setEdit("unavailable")
  useEffect(() => {
    if (editor === "unavailable") toast.error(t("editUnavailable"))
  }, [editor, t])
  const days = new Map<string, CalendarEvent[]>()
  for (const event of accessDenied ? [] : (events.data?.items ?? [])) {
    const key = dayKey(kyiv(event.startsAt))
    if (!days.has(key)) days.set(key, [])
    days.get(key)?.push(event)
  }
  const groups = view === "day" ? [[dayKey(date), days.get(dayKey(date)) ?? []] as const] : [...days]
  const label = new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    weekday: "long",
    day: "numeric",
    month: "long",
  })
  const changeDate = (value: Date) => {
    setDate(kyiv(value))
    setView("day")
  }
  const heading =
    view === "day"
      ? label.format(date)
      : new Intl.DateTimeFormat(locale, { timeZone: zone, month: "long", year: "numeric" }).format(date)
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-semibold text-primary">{t("calendar")}</h1>
          <p className="text-sm text-muted-foreground">{t("zone")}</p>
        </div>
        {actor.lawyer && !accessDenied && (
          <Button onClick={(e) => setEdit({ trigger: e.currentTarget })}>
            <Plus aria-hidden="true" />
            {t("add")}
          </Button>
        )}
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <Card className="space-y-3 px-2 sm:px-4">
          <Calendar
            mode="single"
            required
            timeZone={zone}
            month={month}
            selected={date}
            showOutsideDays={false}
            onSelect={changeDate}
            onMonthChange={setDate}
            modifiers={{ busy: (day) => days.has(dayKey(day)) }}
            modifiersClassNames={{
              busy: "after:pointer-events-none after:absolute after:bottom-1 after:left-1/2 after:size-1.5 after:-translate-x-1/2 after:rounded-full after:bg-accent",
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <Button variant="outline" size="sm" onClick={() => changeDate(new Date())}>
              {t("today")}
            </Button>
            <fieldset
              aria-label={t("calendar")}
              className="flex min-w-0 items-center rounded-xl bg-muted p-1"
            >
              {(["day", "month"] as const).map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant={view === value ? "secondary" : "ghost"}
                  aria-pressed={view === value}
                  onClick={() => setView(value)}
                >
                  {t(value)}
                </Button>
              ))}
            </fieldset>
          </div>
        </Card>
        <Card className="py-2">
          <div className="flex items-center justify-between gap-2 border-b py-2">
            <h2
              ref={listHeading}
              tabIndex={-1}
              className="font-heading text-xl font-semibold text-primary first-letter:uppercase"
              aria-live="polite"
            >
              {heading}
            </h2>
            <div className="flex">
              {[-1, 1].map((step) => (
                <Button
                  key={step}
                  size="icon"
                  variant="ghost"
                  aria-label={t(step < 0 ? "previous" : "next")}
                  onClick={() => setDate(view === "day" ? addDays(date, step) : addMonths(date, step))}
                >
                  {step < 0 ? <ChevronLeft aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                </Button>
              ))}
            </div>
          </div>
          {events.isError ? (
            <div role="alert" className="space-y-3 py-5">
              <p>{t(accessDenied ? "accessDenied" : "loadError")}</p>
              <Button variant="outline" onClick={() => events.refetch()}>
                {t("retry")}
              </Button>
            </div>
          ) : events.isPending ? (
            <ListSkeleton variant="calendar" />
          ) : !groups.length || !groups[0][1].length ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center text-muted-foreground">
              <CalendarDays className="size-8" aria-hidden="true" />
              <p>{t("empty")}</p>
              {view === "day" && days.size > 0 && (
                <Button variant="outline" onClick={() => setView("month")}>
                  {t("showMonth")}
                </Button>
              )}
            </div>
          ) : (
            groups.map(([day, items]) => (
              <section key={day}>
                {view === "month" && (
                  <h3 className="mt-3 bg-muted px-3 py-2 text-sm font-semibold text-primary first-letter:uppercase">
                    {label.format(new Date(items[0].startsAt))}
                  </h3>
                )}
                <ul className="divide-y">
                  {items.map((event) => (
                    <Appointment key={`${event.id}:${event.updatedAt}`} event={event} onEdit={setEdit} />
                  ))}
                </ul>
              </section>
            ))
          )}
        </Card>
      </div>
      {edit && (
        <EventDialog
          event={edit.event}
          title={edit.title}
          date={date}
          caseId={caseId}
          finalFocus={(changed) => {
            const { trigger } = edit
            // A saved or deleted appointment loses its button when the list refreshes.
            if (trigger.isConnected && !trigger.disabled && !(changed && edit.event)) return trigger
            listHeading.current?.scrollIntoView({ block: "nearest" })
            return listHeading.current
          }}
          onClose={(next) => {
            setEdit(undefined)
            if (next) changeDate(next)
          }}
        />
      )}
    </div>
  )
}

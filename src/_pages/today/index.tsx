"use client"
import Link from "next/link"
import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useFormatter, useTranslations } from "next-intl"
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Clock3,
  FolderOpen,
  Plus,
  Search,
  Users,
} from "lucide-react"
import { api } from "@/shared/api"
import { useActor } from "@/shared/session"
import { Badge, Button, buttonVariants, Card, Input, ListSkeleton } from "@/shared/ui"
import type { Snapshot } from "@/features/offline/storage"
import type { today } from "@/server/today"
import { dayKey, useDeviceZone } from "../calendar/model"

type Summary = Awaited<ReturnType<typeof today>>
const row =
  "flex min-h-14 items-center justify-between gap-3 py-3 hover:text-primary hover:underline underline-offset-4"

export function Today({ saved }: { saved?: Snapshot }) {
  const zone = useDeviceZone()
  if (!zone) return <ListSkeleton variant="calendar" />
  return saved ? <SavedToday saved={saved} /> : <LiveToday zone={zone} />
}

function SavedToday({ saved }: { saved: Snapshot }) {
  const [now, setNow] = useState(() => new Date())
  const today = dayKey(now)
  const start = new Date(now).setHours(0, 0, 0, 0)
  const end = new Date(now).setHours(7 * 24, 0, 0, 0)
  const events = saved.events
    .filter((event) => {
      const at = Date.parse(event.startsAt)
      return at >= start && at < end
    })
    .map(({ id, kind, caseNumber, startsAt, court }) => ({
      id,
      kind,
      at: startsAt,
      number: caseNumber,
      court,
      day: dayKey(new Date(startsAt)) === today,
    }))
  const next = events.find((event) => event.kind !== "personal" && Date.parse(event.at) > now.getTime())
  const refreshAt = Math.min(new Date(now).setHours(24, 0, 0, 0), next ? Date.parse(next.at) : Infinity)
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(new Date()), refreshAt - Date.now() + 250)
    return () => window.clearTimeout(timer)
  }, [refreshAt])
  const hearing = events.find(
    (event) => event.kind === "hearing" && Date.parse(event.at) >= now.getTime(),
  )
  const updates = saved.cards.slice(0, 6).map(({ id, number, court, stage, role, updatedAt }) => ({
    id,
    number,
    court,
    stage: role === "client" ? "" : stage,
    updatedAt,
  }))
  return <Dashboard data={{ now: now.toISOString(), events, hearing, updates }} />
}

function LiveToday({ zone }: { zone: string }) {
  const actor = useActor()
  const t = useTranslations("common")
  const { data, isError, refetch } = useQuery({
    queryKey: ["today", actor.id, zone],
    queryFn: ({ signal }) => api<Summary>(`/api/today?${new URLSearchParams({ zone })}`, { signal }),
    refetchOnWindowFocus: "always",
  })
  const refreshAt = data?.refreshAt
  useEffect(() => {
    if (!refreshAt) return
    const timer = window.setTimeout(() => void refetch(), Math.max(1000, refreshAt - Date.now() + 250))
    return () => window.clearTimeout(timer)
  }, [refreshAt, refetch])
  return (
    <>
      {isError && (
        <p role="alert">
          {t("error")}{" "}
          <Button variant="link" onClick={() => void refetch()}>
            {t("retry")}
          </Button>
        </p>
      )}
      {data ? <Dashboard data={data} /> : !isError && <ListSkeleton variant="calendar" />}
    </>
  )
}

type SavedSummary = Pick<Summary, "now" | "events"> & {
  hearing?: Summary["events"][number]
  updates: Pick<Snapshot["cards"][number], "id" | "number" | "court" | "stage" | "updatedAt">[]
}

function Dashboard({ data }: { data: Summary | SavedSummary }) {
  const zone = useDeviceZone() ?? "UTC"
  const cache = useQueryClient()
  const router = useRouter()
  const t = useTranslations("common")
  const f = useFormatter()
  const live = "pending" in data
  const prefetch = live ? undefined : false
  function date(at: string) {
    return f.dateTime(new Date(at), { timeZone: zone, day: "numeric", month: "short" })
  }
  function agenda(deadlines: boolean) {
    const items = data.events.filter((event) =>
      deadlines ? event.kind === "deadline" && event.at >= data.now : event.day,
    )
    const Icon = deadlines ? Clock3 : CalendarDays
    return (
      <Card className="sm:p-6">
        <h2 className="flex items-center gap-2 text-xl">
          <Icon className="size-5" />
          {t(deadlines ? "deadlines" : "schedule")}
        </h2>
        {items.length ? (
          <ul className="mt-2 divide-y">
            {items.map((event) => (
              <li key={event.id}>
                <Link
                  prefetch={prefetch}
                  className={row}
                  href={`/calendar?date=${dayKey(new Date(event.at))}`}
                >
                  <time
                    className="shrink-0 text-sm font-semibold tabular-nums text-primary"
                    dateTime={event.at}
                  >
                    {deadlines && <span className="block">{date(event.at)}</span>}
                    {f.dateTime(new Date(event.at), {
                      timeZone: zone,
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <strong>{t(event.kind)}</strong>
                    {event.number && ` № ${event.number}`}
                    <span className="block text-sm text-muted-foreground">{event.court}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-muted-foreground">{t(deadlines ? "noDeadlines" : "noEvents")}</p>
        )}
        {!deadlines && (
          <Link
            prefetch={prefetch}
            href="/calendar"
            className={buttonVariants({ variant: "outline", className: "mt-5 w-full" })}
          >
            {t("calendar")}
            <ArrowRight />
          </Link>
        )}
      </Card>
    )
  }
  return (
    <section className="@container space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl">{t("home")}</h1>
        <span className="text-muted-foreground">
          {f.dateTime(new Date(data.now), { weekday: "long", timeZone: zone })},{" "}
          {f.dateTime(new Date(data.now), {
            day: "numeric",
            month: "long",
            timeZone: zone,
          })}
        </span>
      </header>
      {live && (
        <div className="flex flex-wrap gap-3">
          <form
            className="relative min-w-0 flex-1 basis-64"
            onSubmit={(event) => {
              event.preventDefault()
              cache.setQueryData(
                ["case-search"],
                String(new FormData(event.currentTarget).get("search") ?? "").trim(),
              )
              router.push("/cases")
            }}
          >
            <Input
              type="search"
              name="search"
              maxLength={512}
              autoComplete="off"
              spellCheck={false}
              aria-label={t("search")}
              placeholder={t("search")}
              className="pr-12"
            />
            <Button
              type="submit"
              variant="ghost"
              size="icon"
              className="absolute top-0 right-0"
              aria-label={t("search")}
            >
              <Search />
            </Button>
          </form>
          <Link href="/cases/new" className={buttonVariants({ className: "max-sm:grow" })}>
            <Plus />
            {t("add")}
          </Link>
        </div>
      )}
      <div className="grid grid-cols-1 items-start gap-5 @3xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <aside className="min-w-0 space-y-3 @3xl:col-start-2 @3xl:row-start-1">
          {data.hearing && (
            <Link
              prefetch={prefetch}
              href={`/calendar?date=${dayKey(new Date(data.hearing.at))}`}
              className="block rounded-xl bg-primary p-4 text-primary-foreground wrap-anywhere hover:underline underline-offset-4"
            >
              <span className="block text-sm">{t("nextHearing")}</span>
              <time className="block text-xl font-semibold" dateTime={data.hearing.at}>
                {date(data.hearing.at)} ·{" "}
                {f.dateTime(new Date(data.hearing.at), {
                  timeZone: zone,
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
              № {[data.hearing.number, data.hearing.court?.trim()].filter(Boolean).join(" · ")}
            </Link>
          )}
          {agenda(false)}
          {live && (
            <Link
              className="flex min-h-11 items-center gap-2 px-2 text-sm text-muted-foreground underline underline-offset-4"
              href="/registry"
            >
              {data.failed
                ? t("sourceError")
                : data.published
                  ? t("status", { date: date(data.published) })
                  : t("noSync")}
            </Link>
          )}
        </aside>
        <div className="min-w-0 space-y-5 @3xl:col-start-1 @3xl:row-start-1">
          {agenda(true)}
          {live && data.pending.length > 0 && (
            <Card className="sm:p-6">
              <h2 className="flex items-center gap-2 text-xl">
                <Users className="size-5" />
                {t("approval")}
              </h2>
              {data.pending.map((item) => (
                <Link className={row} key={item.id} href={`/cases/${item.id}?tab=members`}>
                  {t("case", item)}
                  <Badge variant="warning">{item.count}</Badge>
                </Link>
              ))}
            </Card>
          )}
          {(live || data.updates.length > 0) && (
            <Card className="sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl">{t("updates")}</h2>
                <Link prefetch={prefetch} className={buttonVariants({ variant: "link" })} href="/cases">
                  {t("all")}
                  <ArrowRight />
                </Link>
              </div>
              {data.updates.length ? (
                <ul className="divide-y">
                  {data.updates.map((item) => (
                    <li key={item.id}>
                      <Link prefetch={prefetch} href={`/cases/${item.id}`} className={row}>
                        <span className="wrap-anywhere">
                          <strong className="text-primary">№ {item.number}</strong>
                          <span className="block text-sm text-muted-foreground">
                            {[item.court, item.stage].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        {item.updatedAt && (
                          <time
                            className="shrink-0 text-sm text-muted-foreground"
                            dateTime={item.updatedAt}
                          >
                            {date(item.updatedAt)}
                          </time>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="mt-3 border-t pt-5">
                  <FolderOpen className="mb-3 size-8 text-muted-foreground" />
                  <h3>{t("noCases")}</h3>
                  <p className="mt-1 text-muted-foreground">{t("emptyHint")}</p>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </section>
  )
}

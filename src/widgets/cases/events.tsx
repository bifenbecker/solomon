"use client"

import { useState } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from "lucide-react"
import { TZDate } from "@date-fns/tz"
import type { CaseItem } from "@/entities/case"
import { api } from "@/shared/api"
import { Button, Card, ListSkeleton } from "@/shared/ui"
import { CaseTime, LoadError } from "./common"

type CaseEvent = {
  id: string
  kind: "deadline" | "hearing"
  startsAt: string
  court: string
  room: string
  source: string
}
const zone = "Europe/Kyiv"

export function CaseEvents({ item }: { item: CaseItem }) {
  const t = useTranslations("cases")
  const [year, setYear] = useState(() => new TZDate(Date.now(), zone).getFullYear())
  const params = new URLSearchParams({
    caseId: item.id,
    from: new TZDate(year, 0, 1, zone).toISOString(),
    to: new TZDate(year + 1, 0, 1, zone).toISOString(),
  })
  const query = useQuery({
    queryKey: ["calendar", "case", item.id, year],
    queryFn: ({ signal }) => api<{ items: CaseEvent[] }>(`/api/calendar?${params}`, { signal }),
  })
  return (
    <Card className="space-y-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="icon"
            aria-label={t("previous")}
            onClick={() => setYear(year - 1)}
          >
            <ChevronLeft />
          </Button>
          <h2 className="font-heading text-xl font-semibold text-primary tabular-nums">{year}</h2>
          <Button variant="outline" size="icon" aria-label={t("next")} onClick={() => setYear(year + 1)}>
            <ChevronRight />
          </Button>
        </div>
        {item.role !== "client" && !item.archivedAt && (
          <Button asChild variant="outline">
            <Link href={`/calendar?caseId=${item.id}`}>
              <CalendarDays />
              {t("calendar")}
            </Link>
          </Button>
        )}
      </div>
      {query.isError ? (
        <LoadError retry={() => query.refetch()} />
      ) : !query.data ? (
        <ListSkeleton variant="calendar" />
      ) : query.data.items.length ? (
        <ul className="divide-y">
          {query.data.items.map((event) => (
            <li key={event.id} className="flex flex-wrap gap-3 py-4">
              {event.kind === "deadline" ? (
                <Clock3 className="size-5 text-warning" />
              ) : (
                <CalendarDays className="size-5 text-primary" />
              )}
              <div className="min-w-0 flex-1 basis-44 space-y-1 wrap-anywhere">
                <strong className="font-semibold text-primary">{t(event.kind)}</strong>
                <p className="text-sm text-muted-foreground">
                  {[
                    event.court,
                    event.room && `${t("room")} ${event.room}`,
                    event.source === "registry" && t("fromRegistry"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <CaseTime date={event.startsAt} />
            </li>
          ))}
        </ul>
      ) : (
        <output className="block text-sm text-muted-foreground">{t("noEvents")}</output>
      )}
    </Card>
  )
}

"use client"

import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import { ArrowLeft, CalendarDays, CircleAlert, Clock3 } from "lucide-react"
import type { CaseItem } from "@/entities/case"
import { Button, Card, Skeleton } from "@/shared/ui"

export function CaseTime({ date, dayOnly }: { date: string; dayOnly?: "court" | "local" }) {
  const locale = useLocale()
  return (
    <time dateTime={date} className="tabular-nums">
      {new Date(date).toLocaleString(locale, {
        dateStyle: "medium",
        timeStyle: dayOnly ? undefined : "short",
        timeZone: dayOnly === "court" ? "Europe/Kyiv" : undefined,
      })}
    </time>
  )
}

export function NextEvent({ item }: { item: CaseItem }) {
  const t = useTranslations("cases")
  const deadline =
    item.nextDeadline &&
    (!item.nextHearing || Date.parse(item.nextDeadline) <= Date.parse(item.nextHearing))
  const date = deadline ? item.nextDeadline : item.nextHearing
  if (!date) return <span className="text-sm text-muted-foreground">{t("unscheduled")}</span>
  const Icon = deadline ? Clock3 : CalendarDays
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm @3xl:flex-col @3xl:items-start">
      <span
        className={`inline-flex items-center gap-1.5 font-medium ${deadline ? "text-warning" : "text-primary"}`}
      >
        <Icon className="size-4" />
        {t(deadline ? "deadline" : "hearing")}
      </span>
      <CaseTime date={date} />
    </span>
  )
}

export function BackLink({ item }: { item?: CaseItem }) {
  const t = useTranslations("cases")
  return (
    <Link
      href={item ? `/cases/${item.id}` : "/cases"}
      className="inline-flex min-h-11 max-w-full items-center gap-2 text-sm font-medium wrap-anywhere text-primary hover:underline"
    >
      <ArrowLeft className="size-4 shrink-0" />
      {item ? `№ ${item.number}` : t("back")}
    </Link>
  )
}

export function LoadError({ retry, message }: { retry?: () => void; message?: string }) {
  const t = useTranslations("cases")
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/30 bg-card p-4 text-sm"
    >
      <CircleAlert className="size-5 shrink-0 text-destructive" />
      <span className="min-w-0 flex-1 basis-36 wrap-anywhere">{message ?? t("loadError")}</span>
      {retry && (
        <Button variant="outline" onClick={retry}>
          {t("retry")}
        </Button>
      )}
    </div>
  )
}

export function CaseLoading() {
  const t = useTranslations("cases")
  return (
    <Card className="space-y-4">
      <output className="sr-only">{t("loading")}</output>
      <Skeleton className="h-6 w-1/3" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
    </Card>
  )
}

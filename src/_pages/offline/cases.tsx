"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"
import { ArrowLeft, MessagesSquare } from "lucide-react"
import type { CaseItem } from "@/entities/case"
import { parseParties } from "@/entities/case/parties"
import { lawyerRole, type Card } from "@/features/offline/storage"
import { Badge, buttonVariants, Card as Panel } from "@/shared/ui"
import { CaseRows, LoadError, NextEvent } from "@/widgets/cases"
import { CounterpartyList } from "@/widgets/cases/counterparties"
import { PartiesOverview } from "@/widgets/cases/parties"
import { CaseHeading } from "../cases/detail"
import { CaseList, EmptyCases } from "../cases/list"

function caseItem(card: Card): CaseItem {
  if (card.item) return { ...card.item, parties: null }
  const { id, number, court, stage, role, nextHearing, nextDeadline } = card
  return {
    id,
    number,
    court,
    stage,
    role,
    nextHearing,
    nextDeadline,
    joinedAt: card.joinedAt ?? "",
    updatedAt: card.updatedAt ?? "",
    leadName: "",
    judge: "",
    category: "",
    proceeding: "",
    tags: [],
    manualFields: [],
    parties: null,
    tracking: false,
    registryAt: null,
    createdAt: "",
    archivedAt: null,
    deletedAt: null,
  }
}

function nextDate(item: CaseItem) {
  return Math.min(
    item.nextHearing ? Date.parse(item.nextHearing) : Infinity,
    item.nextDeadline ? Date.parse(item.nextDeadline) : Infinity,
  )
}

function SnapshotOverview({ item, parties }: { item: CaseItem; parties?: string }) {
  const t = useTranslations("cases")
  const fields =
    item.role === "client"
      ? (["court", "leadName"] as const)
      : (["court", "proceeding", "judge", "category", "stage", "leadName"] as const)
  const later =
    item.nextDeadline &&
    item.nextHearing &&
    (Date.parse(item.nextDeadline) <= Date.parse(item.nextHearing)
      ? { ...item, nextDeadline: null }
      : { ...item, nextHearing: null })
  return (
    <div className="grid grid-cols-1 items-start gap-4 wrap-anywhere @3xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <Panel className="flex flex-col items-start gap-3 sm:p-5 @3xl:col-start-2 @3xl:row-start-1">
        <h2 className="font-heading text-xl font-semibold text-primary">{t("upcoming")}</h2>
        <NextEvent item={item} />
        {later && <NextEvent item={later} />}
      </Panel>
      <Panel className="@container space-y-4 sm:p-5 @3xl:col-start-1 @3xl:row-start-1">
        <h2 className="font-heading text-xl font-semibold text-primary">{t("details")}</h2>
        <dl className="divide-y">
          {fields.map((key) => (
            <div
              key={key}
              className="grid gap-1 py-3 first:pt-0 last:pb-0 @xs:grid-cols-[1fr_2fr] @xs:gap-4"
            >
              <dt className="text-sm text-muted-foreground">{t(key)}</dt>
              <dd className="wrap-anywhere">
                {item[key] || <span className="text-sm text-muted-foreground">{t("missing")}</span>}
              </dd>
            </div>
          ))}
        </dl>
        {item.tags.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {item.tags.map((tag) => (
              <Badge key={tag} variant="secondary">
                #{tag}
              </Badge>
            ))}
          </div>
        )}
        {parties && (
          <>
            <h2 className="font-heading text-xl font-semibold text-primary">{t("parties")}</h2>
            <PartiesOverview value={parties} />
          </>
        )}
      </Panel>
    </div>
  )
}

function savedParties(card: Card) {
  if (lawyerRole(card.role) && lawyerRole(card.item?.role) && !card.item?.deletedAt) return card.parties
}

export function OfflineCounterparties({ cards }: { cards: Card[] }) {
  const t = useTranslations("shell")
  const entries = cards.flatMap((card) => {
    const parties = savedParties(card)
    return parties ? [{ id: card.id, number: card.number, parties: parseParties(parties).items }] : []
  })
  return (
    <section className="mx-auto grid w-full max-w-[736px] grid-cols-1 gap-4 pb-12">
      <h1
        tabIndex={-1}
        className="font-heading text-[32px] leading-tight font-semibold text-primary max-[800px]:text-[26px]"
      >
        {t("counterparties")}
      </h1>
      <CounterpartyList
        entries={entries}
        onOpen={(id) => history.pushState(null, "", `/cases/${encodeURIComponent(id)}`)}
      />
    </section>
  )
}

export function OfflineCases({
  cards,
  caseId,
  lawyer,
}: {
  cards: Card[]
  caseId?: string
  lawyer: boolean
}) {
  const t = useTranslations("cases")
  const offline = useTranslations("offline")
  const [view, setView] = useState({ text: "", sort: "next" })
  const available = cards.filter((card) => !card.item?.deletedAt)
  if (caseId) {
    const card = available.find((card) => card.id === caseId)
    const item = card && caseItem(card)
    return (
      <section className="@container min-w-0 space-y-4">
        <a
          href="/cases"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="size-4 shrink-0" />
          {t("back")}
        </a>
        {card && item ? (
          <>
            <header className="flex flex-wrap items-start justify-between gap-3">
              <CaseHeading item={item} />
              {!!card.dialogs?.length && (
                <a className={buttonVariants({ variant: "outline" })} href={`/chats?caseId=${item.id}`}>
                  <MessagesSquare />
                  {t("chat")}
                </a>
              )}
            </header>
            <SnapshotOverview item={item} parties={lawyer ? savedParties(card) : undefined} />
          </>
        ) : (
          <LoadError message={t("unavailable")} />
        )}
      </section>
    )
  }
  const term = view.text.trim().replace(/^№\s*/u, "").toLocaleLowerCase()
  const matches = available
    .filter((card) =>
      [card.number, card.court].some((value) => value?.toLocaleLowerCase().includes(term)),
    )
    .map(caseItem)
    .sort((a, b) => {
      if (view.sort === "number") return a.number.localeCompare(b.number)
      const next = view.sort === "next" ? nextDate(a) - nextDate(b) : 0
      return next || b.updatedAt.localeCompare(a.updatedAt)
    })
  return (
    <CaseList view={view} update={(patch) => setView({ ...view, ...patch })} count={matches.length}>
      {matches.length ? (
        <CaseRows key={`${view.sort}:${term}`} items={matches} offline />
      ) : (
        <EmptyCases title={term ? t("noMatches") : offline("noCases")} />
      )}
    </CaseList>
  )
}

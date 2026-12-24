"use client"

import Link from "next/link"
import { useMutation, useQuery, type UseQueryResult } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { ChevronDown, ExternalLink, LockKeyhole, PencilLine, RefreshCw } from "lucide-react"
import type { ReactNode } from "react"
import { toast } from "sonner"
import type { CaseItem } from "@/entities/case"
import { publicCaseFields } from "@/entities/case/public-fields"
import { syncCase, useInvalidation, useParties, type RegistryItem } from "@/features/cases"
import { useCompanySync } from "@/features/cases/company"
import { api } from "@/shared/api"
import { Badge, Button, buttonVariants, Card } from "@/shared/ui"
import { CaseLoading, CaseTime, LoadError, NextEvent } from "./common"
import { PartiesOverview } from "./parties"

type History = {
  participants?: RegistryItem["participants"]
  number?: string
  court?: string
  proceeding?: string
  history: { date: string; stage: string }[]
  decisions: { id: string; date: string; url: string }[]
}

function Disclosure({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <details className="group border-t open:pb-2">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-medium text-primary [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-4 shrink-0 group-open:rotate-180" />
      </summary>
      {children}
    </details>
  )
}

function Registry({ item, data }: { item: CaseItem; data: UseQueryResult<History> }) {
  const t = useTranslations("cases")
  const refresh = useInvalidation()
  const sync = useMutation({
    mutationFn: () => syncCase(item.id),
    onSuccess(result) {
      if (result.status === "updated" || result.status === "unchanged")
        toast.success(t(result.status === "updated" ? "synced" : "unchanged"))
      void refresh("cases", "calendar", "registry")
    },
  })
  return (
    <Card className="space-y-3 sm:p-5 @3xl:col-start-2 @3xl:row-start-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-xl font-semibold text-primary">{t("registry")}</h2>
        <Badge variant={item.tracking ? "success" : "secondary"}>
          {t(item.tracking ? "tracking" : "notTracking")}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {item.registryAt ? (
          <>
            {t("sourceDate")}: <CaseTime date={item.registryAt} />
          </>
        ) : (
          t("notSynced")
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={sync.isPending} onClick={() => sync.mutate()}>
          <RefreshCw className={sync.isPending ? "motion-safe:animate-spin" : ""} />
          {t(sync.isPending ? "working" : "sync")}
        </Button>
        <Link className={buttonVariants({ variant: "ghost" })} href="/registry">
          {t("sources")}
        </Link>
      </div>
      {sync.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("registryError")}
        </p>
      )}
      {(sync.data?.status === "missing" || sync.data?.status === "ambiguous") && (
        <output className="block text-sm text-warning">
          {t(sync.data.status === "ambiguous" ? "ambiguous" : "unmatched")}
        </output>
      )}
      {data.isError ? (
        <LoadError retry={() => data.refetch()} />
      ) : !data.data ? (
        <CaseLoading />
      ) : (
        <div>
          <Disclosure title={`${t("decisions")} · ${data.data.decisions.length}`}>
            {data.data.decisions.length ? (
              <ul className="max-h-[50dvh] divide-y overflow-y-auto">
                {data.data.decisions.map((decision) => (
                  <li key={decision.id}>
                    <a
                      className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 text-sm text-primary hover:underline"
                      href={decision.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span className="inline-flex items-center gap-1 font-medium">
                        № {decision.id}
                        <ExternalLink className="size-3.5" />
                      </span>
                      <CaseTime date={decision.date} dayOnly="court" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noDecisions")}</p>
            )}
          </Disclosure>
          <Disclosure title={`${t("history")} · ${data.data.history.length}`}>
            {data.data.history.length ? (
              <ol aria-label={t("history")} className="divide-y">
                {data.data.history.map((event) => (
                  <li
                    key={`${event.date}-${event.stage}`}
                    className="space-y-1 py-3 text-sm wrap-anywhere"
                  >
                    <span className="text-muted-foreground">
                      <CaseTime date={event.date} dayOnly="court" />
                    </span>
                    <p>{event.stage}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noHistory")}</p>
            )}
          </Disclosure>
        </div>
      )}
    </Card>
  )
}

export function CaseOverview({ item }: { item: CaseItem }) {
  const t = useTranslations("cases")
  const text = useParties(item)
  const lawyer = item.role !== "client"
  const registry = useQuery({
    queryKey: ["registry", "cases", item.id, item.role],
    queryFn: ({ signal }) => api<History>(`/api/registry/cases/${item.id}`, { signal }),
    enabled: lawyer,
    gcTime: 0,
  })
  const source =
    registry.isSuccess && !registry.isFetching && registry.isFetchedAfterMount
      ? registry.data
      : undefined
  const participants =
    item.tracking &&
    source?.number === item.number &&
    source.court === item.court &&
    source.proceeding === item.proceeding
      ? source.participants
      : undefined
  const refreshCompany = useCompanySync(item, text, participants)
  const fields = publicCaseFields(item)
  return (
    <div className="grid grid-cols-1 items-start gap-3 wrap-anywhere @3xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @3xl:grid-rows-[auto_1fr] @3xl:gap-5">
      <Card className="flex flex-col items-start gap-3 sm:p-5 @3xl:col-start-2 @3xl:row-start-1">
        <h2 className="font-heading text-xl font-semibold text-primary">{t("upcoming")}</h2>
        <NextEvent item={item} />
        <Link
          className={buttonVariants({ variant: "link", className: "px-0" })}
          href={`/cases/${item.id}?tab=events`}
          scroll={false}
        >
          {t("allEvents")}
        </Link>
      </Card>
      <Card className="space-y-4 sm:p-5 @3xl:col-start-1 @3xl:row-span-2 @3xl:row-start-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-xl font-semibold text-primary">{t("details")}</h2>
          {lawyer && (
            <Link
              href={`/cases/${item.id}/edit`}
              className={buttonVariants({ variant: "ghost", className: "px-2" })}
            >
              <PencilLine />
              {t(fields.length < 5 ? "cardUi.complete" : "cardUi.change")}
            </Link>
          )}
        </div>
        {fields.length ? (
          <dl className="divide-y">
            {fields.map((key) => (
              <div key={key} className="grid grid-cols-[36%_1fr] gap-3 py-3 first:pt-0 last:pb-0">
                <dt className="text-sm text-muted-foreground">{t(key)}</dt>
                <dd>{item[key]}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-muted-foreground">{t(lawyer ? "cardUi.empty" : "noCourt")}</p>
        )}
        {item.tags.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {item.tags.map((tag) => (
              <Badge key={tag} variant="secondary">
                #{tag}
              </Badge>
            ))}
          </div>
        )}
        <p className="text-sm text-muted-foreground">
          {t("leadName")} · {item.leadName || t("missing")}
        </p>
        {lawyer && (
          <Disclosure
            title={
              <span className="flex items-center gap-2">
                <LockKeyhole className="size-4" />
                {t("parties")}
              </span>
            }
          >
            {text ? (
              <PartiesOverview value={text} onRefresh={refreshCompany} />
            ) : (
              <p className="text-sm text-muted-foreground">
                {t(text === null ? "lockedEdit" : text === undefined ? "opening" : "missing")}
              </p>
            )}
          </Disclosure>
        )}
      </Card>
      {lawyer && <Registry item={item} data={registry} />}
    </div>
  )
}

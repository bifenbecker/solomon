"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, CheckCircle2, Clock3, ExternalLink, RefreshCw } from "lucide-react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { api, post, problemDetail } from "@/shared/api"
import { useActor } from "@/shared/session"
import { Alert, AlertDescription, Badge, Button, Card, ListSkeleton, Skeleton } from "@/shared/ui"

type Source = {
  source: string
  dataset: string
  publishedAt: string
  importedAt: string | null
  stale: boolean
  rows: number
  rejected: number
}
type Status = {
  job: {
    requestedAt: string | null
    checkedAt: string | null
    availableAt: string | null
    stalled: boolean
    orphaned: boolean
    heartbeat: string | null
    issues: Array<{ source: string | null; code: string }>
    phase: "idle" | "failed" | "metadata" | "download" | "publish" | "sync"
    source: string | null
    progress: number
    error: string | null
  }
  datasets: { hearings: string; stages: string }
  sources: Source[]
}
type Choice = { court: string; proceeding: string; judge: string; stage: string }
type Ambiguity = { id: string; number: string; choices: Choice[] }

function MatchChoices() {
  const t = useTranslations("registry")
  const client = useQueryClient()
  const queryKey = ["cases", "registry-choices"]
  const list = useQuery({
    queryKey,
    queryFn: () => api<{ items: Ambiguity[] }>("/api/registry/choices"),
  })
  const select = useMutation({
    mutationFn: ({ caseId, choice }: { caseId: string; choice: Choice }) =>
      post("/api/registry/sync", {
        caseId,
        choice: { court: choice.court, proceeding: choice.proceeding },
      }),
    onSuccess: async () => {
      toast.success(t("selected"))
      await client.invalidateQueries({ queryKey: ["cases"] })
    },
    onError: (error) => {
      toast.error(problemDetail(error, t("selectFailed")))
      void client.invalidateQueries({ queryKey })
    },
  })
  if (list.isError)
    return (
      <Button variant="outline" onClick={() => void list.refetch()}>
        {t("retryChoices")}
      </Button>
    )
  if (!list.data?.items.length) return null
  return (
    <section className="space-y-3">
      <h2 className="font-heading text-xl font-semibold text-primary">{t("choices")}</h2>
      <p className="text-sm text-muted-foreground">{t("chooseHint")}</p>
      {list.data.items.map((record) => (
        <Card key={record.id}>
          <Link
            href={`/cases/${record.id}`}
            className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4"
          >
            № {record.number}
          </Link>
          <ul className="divide-y">
            {record.choices.map((choice) => (
              <li
                key={JSON.stringify([choice.court, choice.proceeding])}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-medium">{choice.court}</p>
                  <p className="text-sm text-muted-foreground">
                    {[choice.proceeding, choice.judge, choice.stage].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Button
                  variant="outline"
                  disabled={select.isPending}
                  aria-label={`${t("choose")} ${choice.court} ${choice.proceeding}`}
                  onClick={() => select.mutate({ caseId: record.id, choice })}
                >
                  {t("choose")}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </section>
  )
}

function isPending(job: Status["job"]) {
  return !!job.requestedAt || !["idle", "failed"].includes(job.phase)
}

function statusLabel(job: Status["job"]) {
  if (job.orphaned) return "orphaned"
  if (job.requestedAt) return job.stalled ? "queueDelayed" : "queued"
  if (job.stalled) return "stalled"
  if (job.phase === "idle" && !job.checkedAt) return "empty"
  return job.phase
}

function StatusPanel() {
  const t = useTranslations("registry")
  const format = new Intl.DateTimeFormat(useLocale(), { dateStyle: "medium", timeStyle: "short" })
  const date = (iso: string) => format.format(new Date(iso))
  const sourceName = (name: string) => {
    if (name === "stages" || name === "hearings" || name === "decisions") return t(name)
    return `${t("decisions")} · ${name}`
  }
  const status = useQuery({
    queryKey: ["registry", "status"],
    queryFn: () => api<Status>("/api/registry/status"),
    refetchInterval: ({ state }) => (state.data && isPending(state.data.job) ? 60_000 : false),
  })
  const request = useMutation({
    mutationFn: () =>
      post<{ state: "queued" | "busy" | "cooldown"; availableAt?: string }>("/api/registry/status"),
    onSuccess: ({ state, availableAt }) => {
      if (state === "cooldown" && availableAt) toast.info(t("cooldown", { date: date(availableAt) }))
      else toast.info(t(state === "busy" ? "busy" : "queued"))
      void status.refetch()
    },
    onError: () => toast.error(t("requestFailed")),
  })
  if (status.isPending)
    return (
      <div className="space-y-4">
        <Card className="space-y-4">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-4 w-3/4" />
        </Card>
        <ListSkeleton variant="documents" />
      </div>
    )
  if (status.isError)
    return (
      <Alert variant="destructive">
        <AlertTriangle aria-hidden />
        <AlertDescription>
          {t("loadFailed")}{" "}
          <Button variant="link" onClick={() => void status.refetch()}>
            {t("retry")}
          </Button>
        </AlertDescription>
      </Alert>
    )
  const { job, sources, datasets } = status.data
  const pending = isPending(job)
  const delayed = job.orphaned || job.stalled
  const running = pending && !delayed
  const issues = job.requestedAt ? [] : job.issues
  const hasErrors = issues.length > 0 || (!job.requestedAt && !!job.error)
  const timestamp = job.requestedAt ?? job.heartbeat
  const names = [
    "hearings",
    "stages",
    ...sources.map((item) => item.source).filter((name) => /^\d{4}$/.test(name)),
  ]
  return (
    <>
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <output className="flex flex-wrap items-center gap-2 font-semibold text-primary">
              {delayed || hasErrors ? (
                <AlertTriangle aria-hidden className="size-5 text-destructive" />
              ) : running ? (
                <Clock3 aria-hidden className="size-5" />
              ) : job.checkedAt ? (
                <CheckCircle2 aria-hidden className="size-5 text-success" />
              ) : null}
              {t(statusLabel(job))}
              {job.source && <span className="text-sm font-normal">{sourceName(job.source)}</span>}
            </output>
            {pending && timestamp && (
              <p className="mt-1 text-sm text-muted-foreground">
                {t(job.requestedAt ? "requested" : "heartbeat")}: {date(timestamp)}
              </p>
            )}
            <p className="mt-1 text-sm text-muted-foreground">
              {t("checked")}: {job.checkedAt ? date(job.checkedAt) : "—"}
            </p>
          </div>
          <Button onClick={() => request.mutate()} disabled={request.isPending || pending}>
            <RefreshCw aria-hidden className={running ? "motion-safe:animate-spin" : ""} />
            {t("refresh")}
          </Button>
        </div>
        {running && job.phase === "download" && (
          <div className="flex items-center gap-3 text-sm tabular-nums">
            <progress
              className="h-2 w-full min-w-0 accent-primary"
              aria-label={t("download")}
              max={100}
              value={job.progress}
            />
            {job.progress}%
          </div>
        )}
        {delayed && (
          <Alert variant="destructive">
            <AlertTriangle aria-hidden />
            <AlertDescription>{t(job.orphaned ? "restart" : "delayHint")}</AlertDescription>
          </Alert>
        )}
        {hasErrors && (
          <Alert variant="destructive">
            <AlertTriangle aria-hidden />
            <AlertDescription>
              {issues.length ? (
                <ul className="space-y-1">
                  {issues.map(({ source, code }) => (
                    <li key={source ?? "sync"}>
                      <strong>{source === null ? t("syncLabel") : sourceName(source)}:</strong>{" "}
                      {t(`error.${code}`)}
                    </li>
                  ))}
                </ul>
              ) : (
                job.error && t(`error.${job.error}`)
              )}
              {!pending && <p>{t("lastGood")}</p>}
            </AlertDescription>
          </Alert>
        )}
      </Card>
      <MatchChoices />
      <section className="space-y-3">
        <h2 className="font-heading text-xl font-semibold text-primary">{t("sources")}</h2>
        <Card className="@container divide-y px-5 py-0">
          {names.map((name) => {
            const item = sources.find((row) => row.source === name)
            const dataset = item?.dataset ?? (name === "hearings" ? datasets.hearings : datasets.stages)
            return (
              <div
                key={name}
                className="grid grid-cols-1 items-center gap-2 py-4 @2xl:grid-cols-[1.4fr_1fr_1fr] @2xl:gap-4"
              >
                <div>
                  <a
                    className="inline-flex min-h-11 items-center gap-2 font-medium text-primary underline underline-offset-4"
                    href={`https://data.gov.ua/dataset/${dataset}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {sourceName(name)} <ExternalLink aria-hidden className="size-4 shrink-0" />
                  </a>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    {item?.stale && <Badge variant="warning">{t("stale")}</Badge>}
                    {item?.importedAt ? (
                      <span>{t("rows", { count: item.rows })}</span>
                    ) : (
                      <span>{t("noIndex")}</span>
                    )}
                    {!!item?.rejected && (
                      <Badge variant="warning">{t("skipped", { count: item.rejected })}</Badge>
                    )}
                  </div>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">{t("published")}</p>
                  {item ? date(item.publishedAt) : "—"}
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">{t("imported")}</p>
                  {item?.importedAt ? date(item.importedAt) : "—"}
                </div>
              </div>
            )
          })}
        </Card>
        <p className="max-w-3xl text-sm text-muted-foreground">{t("scope")}</p>
      </section>
    </>
  )
}

export function RegistryPage() {
  const actor = useActor()
  const t = useTranslations("registry")
  return (
    <div className="space-y-6 wrap-anywhere">
      <h1 className="font-heading text-3xl font-semibold text-primary">{t("title")}</h1>
      {actor.lawyer ? (
        <StatusPanel />
      ) : (
        <Alert>
          <AlertDescription>{t("restricted")}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

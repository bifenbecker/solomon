"use client"

import { useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CalendarClock, KeyRound, ShieldCheck } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { api, post } from "@/shared/api"
import { useActor } from "@/shared/session"
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Badge,
  Button,
  Card,
  ListSkeleton,
} from "@/shared/ui"
import { caseLabel, type CaseSummary } from "./case"
import { GrantForm } from "./grant"

type Dashboard = {
  grants: { id: string; expiresAt: string; cases: CaseSummary[] }[]
  proposals: (CaseSummary & {
    id: string
    expiresAt: string
    kind: "deadline" | "hearing"
    startsAt: string
  })[]
}
type Decision = { action: "approve" | "reject" | "revoke"; id: string }

function Confirm({
  action,
  details,
  disabled,
  submit,
}: {
  action: Decision["action"]
  details: string
  disabled: boolean
  submit: () => void
}) {
  const t = useTranslations("mcp")
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant={action === "approve" ? "default" : "outline"} disabled={disabled}>
          {t(action)}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(`confirm.${action}`)}</AlertDialogTitle>
          <AlertDialogDescription>{details}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction variant={action === "approve" ? "default" : "destructive"} onClick={submit}>
            {t(action)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function McpPage() {
  const actor = useActor()
  const locale = useLocale()
  const t = useTranslations("mcp")
  const client = useQueryClient()
  const { data, isError, refetch } = useQuery({
    queryKey: ["mcp", actor.id],
    queryFn: ({ signal }) => api<Dashboard>("/api/mcp", { signal }),
    enabled: actor.lawyer,
    staleTime: 0,
    gcTime: 0,
  })
  const decision = useMutation({
    mutationFn: (command: Decision) => post("/api/mcp", command),
    onSuccess: (_, { action }) => toast.success(t(`done.${action}`)),
    onError: (error) => toast.error(t(error.message === "mcp_duplicate" ? "duplicate" : "changed")),
    onSettled: () => client.invalidateQueries({ queryKey: ["mcp"] }),
  })

  useEffect(() => {
    if (!data || isError) return
    const next = Math.min(
      ...data.grants.map((g) => Date.parse(g.expiresAt)),
      ...data.proposals.map((p) => Date.parse(p.startsAt)),
    )
    if (!Number.isFinite(next)) return
    const timer = window.setTimeout(() => void refetch(), Math.max(1000, next - Date.now() + 200))
    return () => window.clearTimeout(timer)
  }, [data, isError, refetch])

  if (!actor.lawyer)
    return (
      <Alert>
        <AlertDescription>{t("forbidden")}</AlertDescription>
      </Alert>
    )
  const format = new Intl.DateTimeFormat(locale, {
    timeZone: "Europe/Kyiv",
    dateStyle: "medium",
    timeStyle: "long",
  })
  const date = (value: string) => format.format(new Date(value))
  const expires = (value: string) => t("expires", { date: date(value) })

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <h1 className="font-heading text-3xl font-semibold text-primary">{t("title")}</h1>
        <p className="max-w-3xl text-muted-foreground">{t("intro")}</p>
        <p className="flex max-w-3xl items-start gap-2 text-sm text-primary">
          <ShieldCheck className="size-5 shrink-0" aria-hidden="true" />
          {t("privacy")}
        </p>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-4">
          <GrantForm key={actor.id} />
          <details className="rounded-xl border bg-card px-4 text-sm">
            <summary className="cursor-pointer py-3 font-medium text-primary">{t("setup")}</summary>
            <p className="pb-4 leading-relaxed wrap-anywhere text-muted-foreground">{t("guide")}</p>
          </details>
        </div>
        {isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              {t("loadError")}{" "}
              <Button variant="link" onClick={() => refetch()}>
                {t("retry")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : !data ? (
          <ListSkeleton variant="calendar" />
        ) : (
          <div className="min-w-0 space-y-5 wrap-anywhere">
            <Card className="sm:p-5">
              <h2 className="flex items-center gap-2 font-heading text-xl font-semibold text-primary">
                <CalendarClock className="size-5 shrink-0" aria-hidden="true" />
                {t("pending")}
                <Badge variant="secondary">{data.proposals.length}</Badge>
              </h2>
              {!data.proposals.length && (
                <p className="mt-2 text-sm text-muted-foreground">{t("emptyProposals")}</p>
              )}
              <ul className="divide-y">
                {data.proposals.map((p) => {
                  const event = `${t(p.kind)} · ${date(p.startsAt)} · ${caseLabel(p)}`
                  return (
                    <li key={p.id} className="space-y-2 py-4 last:pb-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={p.kind === "deadline" ? "warning" : "secondary"}>
                          {t(p.kind)}
                        </Badge>
                        <time className="font-semibold tabular-nums text-primary" dateTime={p.startsAt}>
                          {date(p.startsAt)}
                        </time>
                      </div>
                      <p>{caseLabel(p)}</p>
                      <p className="text-sm text-muted-foreground">{expires(p.expiresAt)}</p>
                      <div className="flex flex-wrap gap-2">
                        {(["approve", "reject"] as const).map((action) => (
                          <Confirm
                            key={action}
                            action={action}
                            details={`${event}. ${action === "approve" ? t(`visibility.${p.kind}`) : ""}`}
                            disabled={decision.isPending}
                            submit={() => decision.mutate({ action, id: p.id })}
                          />
                        ))}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </Card>
            <Card className="sm:p-5">
              <h2 className="flex items-center gap-2 font-heading text-xl font-semibold text-primary">
                <KeyRound className="size-5 shrink-0" aria-hidden="true" />
                {t("active")}
                <Badge variant="secondary">{data.grants.length}</Badge>
              </h2>
              {!data.grants.length && (
                <p className="mt-2 text-sm text-muted-foreground">{t("emptyGrants")}</p>
              )}
              <ul className="divide-y">
                {data.grants.map((grant) => {
                  const names = grant.cases.map(caseLabel).join("; ")
                  return (
                    <li
                      key={grant.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-4 last:pb-0"
                    >
                      <div className="min-w-0 flex-auto basis-52">
                        <p className="font-medium">{names}</p>
                        <p className="text-sm text-muted-foreground">{expires(grant.expiresAt)}</p>
                      </div>
                      <Confirm
                        action="revoke"
                        details={`${names}. ${t("revokeHint")}`}
                        disabled={decision.isPending}
                        submit={() => decision.mutate({ action: "revoke", id: grant.id })}
                      />
                    </li>
                  )
                })}
              </ul>
            </Card>
          </div>
        )}
      </div>
    </div>
  )
}

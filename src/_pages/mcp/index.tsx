"use client"

import { useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CalendarClock, Copy, Download, KeyRound, ShieldCheck } from "lucide-react"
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
  buttonVariants,
  Card,
  ListSkeleton,
} from "@/shared/ui"
import { caseLabel, type CaseSummary } from "./case"
import { GrantForm } from "./grant"

type Dashboard = {
  grants: { id: string; expiresAt: string | null; cases: CaseSummary[] }[]
  proposals: (CaseSummary & {
    id: string
    expiresAt: string | null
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
      <AlertDialogTrigger
        disabled={disabled}
        render={<Button variant={action === "approve" ? "default" : "outline"} />}
      >
        {t(action)}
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

const args = ["-e", "require(require('node:os').homedir()+'/.config/solomon/mcp.cjs')"]
const command = `node -e "${args[1]}"`

function Setup({ origin }: { origin: string }) {
  const t = useTranslations("mcp")
  const clients = [
    ["Claude Code", `claude mcp add --scope user --transport stdio solomon -- ${command}`],
    ["Codex CLI", `codex mcp add solomon -- ${command}`],
    [
      "Claude Desktop",
      JSON.stringify({ mcpServers: { solomon: { command: "node", args } } }, null, 2),
      t("claudeDesktop"),
    ],
    [
      "Codex Desktop",
      `[mcp_servers.solomon]\ncommand = "node"\nargs = ${JSON.stringify(args)}`,
      t("codexDesktop"),
    ],
  ]
  return (
    <Card className="space-y-3 text-sm sm:p-5">
      <h2 className="font-heading text-xl font-semibold text-primary">{t("setup")}</h2>
      <p>{t("downloadHint")}</p>
      <a className={buttonVariants({ variant: "outline" })} href="/solomon-mcp.cjs" download>
        <Download aria-hidden="true" />
        {t("download")}
      </a>
      <p>{t("guide")}</p>
      <code className="block rounded-lg bg-muted p-3 break-all select-all">
        node solomon-mcp.cjs --setup {origin}
      </code>
      <p>{t("chooseClient")}</p>
      {clients.map(([name, text, hint]) => (
        <details key={name}>
          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-primary">{name}</summary>
          {hint && <p className="mb-2 wrap-anywhere">{hint}</p>}
          <pre className="rounded-lg bg-muted p-3 whitespace-pre-wrap break-all select-all">{text}</pre>
          <Button
            className="mt-2"
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text)
                toast.success(t("setupCopied"))
              } catch {
                toast.error(t("manualCopy"))
              }
            }}
          >
            <Copy aria-hidden="true" />
            {t(hint ? "copyConfig" : "copyCommand")}
          </Button>
        </details>
      ))}
    </Card>
  )
}

export function McpPage({ origin }: { origin: string }) {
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
      ...data.grants.map((g) => (g.expiresAt ? Date.parse(g.expiresAt) : Infinity)),
      ...data.proposals.map((p) => Date.parse(p.startsAt)),
    )
    if (!Number.isFinite(next)) return
    const timer = window.setTimeout(
      () => void refetch(),
      Math.min(2147483647, Math.max(1000, next - Date.now() + 200)),
    )
    return () => window.clearTimeout(timer)
  }, [data, isError, refetch])

  if (!actor.lawyer)
    return (
      <Alert>
        <AlertDescription>{t("forbidden")}</AlertDescription>
      </Alert>
    )
  const format = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "long",
  })
  const date = (value: string) => format.format(new Date(value))
  const expires = (value: string) => t("expires", { date: date(value) })

  return (
    <div className="@container space-y-5">
      <header className="space-y-2">
        <h1 className="font-heading text-3xl font-semibold text-primary">{t("title")}</h1>
        <p className="max-w-3xl text-muted-foreground">{t("intro")}</p>
        <p className="flex max-w-3xl items-start gap-2 text-sm text-primary">
          <ShieldCheck className="size-5 shrink-0" aria-hidden="true" />
          {t("privacy")}
        </p>
      </header>
      <div className="grid grid-cols-1 items-start gap-5 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-4">
          <GrantForm key={actor.id} />
          <Setup origin={origin} />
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
                      {p.expiresAt && (
                        <p className="text-sm text-muted-foreground">{expires(p.expiresAt)}</p>
                      )}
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
                  const names = grant.expiresAt
                    ? grant.cases.map(caseLabel).join("; ")
                    : `${t("account")} · ${grant.id.slice(0, 8)}`
                  return (
                    <li
                      key={grant.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-4 last:pb-0"
                    >
                      <div className="min-w-0 flex-auto basis-52">
                        <p className="font-medium">{names}</p>
                        <p className="text-sm text-muted-foreground">
                          {grant.expiresAt ? expires(grant.expiresAt) : t("untilRevoked")}
                        </p>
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

"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { ArrowLeft, ArrowUpRight, LockKeyhole, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { invalidate } from "@/features/offline/storage"
import { api } from "@/shared/api"
import { cn } from "@/shared/lib/utils"
import { useActor } from "@/shared/session"
import {
  Button,
  buttonVariants,
  Card,
  ListSkeleton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui"
import { Composer } from "./composer"
import { Feed } from "./feed"
import { HistoryShare } from "./history"
import { accessLost, base, type Channels, type Mode } from "./model"

type Props = {
  caseId: string
  mode: Mode
  initialClientId?: string
  caseNumber?: string
  embedded?: boolean
}

export function ChatBack({ caseId }: { caseId?: string }) {
  const t = useTranslations("materials")
  return (
    <Link
      className={cn(buttonVariants({ size: "icon", variant: "ghost" }), "rounded-full md:hidden")}
      data-chat-back
      href={caseId ? `/cases/${caseId}` : "/chats"}
      aria-label={t(caseId ? "backToCase" : "backToChats")}
      replace
      prefetch={false}
    >
      <ArrowLeft className="size-5" aria-hidden="true" />
    </Link>
  )
}

export function Materials(props: Props) {
  const actor = useActor()
  return (
    <Panel
      key={JSON.stringify([actor.id, actor.deviceId, props.caseId, props.mode, props.initialClientId])}
      {...props}
    />
  )
}

function Panel({ caseId, mode, initialClientId, caseNumber, embedded }: Props) {
  const actor = useActor()
  const t = useTranslations("materials")
  const [dialog, setDialog] = useState(initialClientId ?? "")
  const [filter, setFilter] = useState<{ clientId: string; query: string }>()
  const searchButton = useRef<HTMLButtonElement>(null)
  const [drafts] = useState(() => new Map<string, string>())
  const [denied, setDenied] = useState(false)
  const onDenied = useCallback(
    (error: unknown) => {
      drafts.clear()
      setFilter(undefined)
      setDenied(true)
      if (error instanceof Error && error.message === "revoked")
        window.dispatchEvent(new CustomEvent("solomon:expired"))
      else void invalidate(actor.deviceId)
    },
    [actor.deviceId, drafts],
  )
  const channels = useQuery({
    queryKey: ["materials", caseId, actor.deviceId, "channels"],
    queryFn: async ({ signal }) => {
      try {
        return await api<Channels>(`${base}/channels?${new URLSearchParams({ caseId })}`, { signal })
      } catch (error) {
        if (!signal.aborted && accessLost(error)) onDenied(error)
        throw error
      }
    },
    staleTime: 0,
    gcTime: 0,
  })
  const client = channels.data?.role === "client"
  const clientId = client ? actor.id : mode === "notes" ? "" : dialog
  const query = filter?.clientId === clientId ? filter.query : undefined
  const searching = query !== undefined
  const scope = useMemo(
    () => ({
      caseId,
      kind: mode,
      ...(clientId && { clientId }),
    }),
    [caseId, mode, clientId],
  )
  useEffect(() => {
    const data = channels.data
    if (!data) return
    for (const id of drafts.keys()) {
      if (client ? id !== actor.id : id && !data.clients.some((item) => item.id === id && item.active))
        drafts.delete(id)
    }
  }, [channels.data, drafts, client, actor.id])
  const chat = mode === "chat"
  const back = chat && <ChatBack caseId={embedded ? caseId : undefined} />
  if (channels.isPending)
    return (
      <div>
        {back}
        <ListSkeleton variant={chat ? "chat" : "documents"} />
      </div>
    )
  const warning = (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm text-destructive"
    >
      {t("loadError")}
      <Button
        variant="outline"
        disabled={channels.isFetching}
        onClick={async () => {
          const result = await channels.refetch()
          if (result.isSuccess) setDenied(false)
        }}
      >
        {t("retry")}
      </Button>
    </div>
  )
  if (!channels.data || denied || accessLost(channels.error) || (client && mode === "notes"))
    return (
      <Card className="overflow-y-auto">
        {back}
        {warning}
      </Card>
    )
  const { clients, maxFileBytes } = channels.data
  const selected = clients.find((entry) => entry.id === clientId)
  const unavailable = !client && !!clientId && !selected
  const composer =
    selected?.active === false ? (
      <p className="p-4 text-sm text-muted-foreground">{t("readOnly")}</p>
    ) : (
      <Composer scope={scope} maxFileBytes={maxFileBytes} drafts={drafts} onDenied={onDenied} />
    )
  function search(value?: string) {
    setFilter(value === undefined ? undefined : { clientId, query: value })
    if (value === undefined) searchButton.current?.focus({ preventScroll: true })
  }
  return (
    <Card
      className={cn(
        "overflow-hidden p-0",
        chat && "flex min-h-0 flex-1 flex-col max-md:rounded-none max-md:border-0 max-md:shadow-none",
      )}
      data-unsent={[...drafts].some(([id, value]) => id !== (clientId ?? "") && value) || undefined}
    >
      {channels.isError && warning}
      {channels.data.role === "lead" && <HistoryShare caseId={caseId} />}
      <div
        data-chat-header={chat || undefined}
        className={
          chat
            ? "grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1 border-b p-2 md:flex md:gap-3 md:px-4 md:py-3"
            : undefined
        }
      >
        {back}
        <div
          data-chat-details={chat || undefined}
          className={cn(
            "min-w-0 items-center justify-between",
            chat ? "contents flex-1 gap-2 md:flex" : "flex flex-wrap gap-3 border-b p-3 sm:p-4",
          )}
        >
          <div className="min-w-0 space-y-0.5">
            {caseNumber && (
              <Link
                data-chat-case
                href={`/cases/${caseId}`}
                aria-label={`${t("openCase")} № ${caseNumber}`}
                title={`№ ${caseNumber}`}
                prefetch={false}
                className={cn(
                  "flex items-center gap-1 font-heading text-lg leading-6 font-semibold text-primary hover:underline",
                  embedded && "md:hidden",
                )}
              >
                <span className="truncate">№ {caseNumber}</span>
                <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            )}
            {(!chat || client || clientId || !clients.length) && (
              <p
                className={cn(
                  "flex items-center gap-2 text-sm font-medium text-primary",
                  chat && "leading-4",
                )}
              >
                {!chat && <LockKeyhole className="size-4 shrink-0" aria-hidden="true" />}
                {client ? t("lawyers") : clientId ? t("shared") : t("internal")}
              </p>
            )}
            {chat && (
              <p className="flex items-center gap-1 text-xs text-success">
                <LockKeyhole className="size-3.5 shrink-0" aria-hidden="true" />
                {t("confidential")}
              </p>
            )}
          </div>
          {!client && mode !== "notes" && (clients.length > 0 || unavailable) && (
            <Select
              value={dialog ? `client:${dialog}` : "internal"}
              onValueChange={(value) => {
                setFilter(undefined)
                setDialog(value === "internal" ? "" : value.slice(7))
              }}
            >
              <SelectTrigger
                aria-label={t("dialog")}
                className={
                  chat
                    ? cn(
                        "col-span-full row-start-2 text-sm md:max-w-72 md:flex-1 md:basis-44",
                        searching && "max-md:hidden",
                      )
                    : "sm:max-w-80"
                }
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="internal">{t("internal")}</SelectItem>
                {unavailable && (
                  <SelectItem value={`client:${dialog}`} disabled>
                    {t("unavailable")}
                  </SelectItem>
                )}
                {clients.map((entry) => (
                  <SelectItem key={entry.id} value={`client:${entry.id}`}>
                    {entry.name}
                    {!entry.active && ` · ${t("archived")}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        {chat && !unavailable && (
          <Button
            ref={searchButton}
            variant="ghost"
            size="icon"
            className="rounded-full"
            aria-expanded={searching}
            aria-label={t(searching ? "closeSearch" : "search")}
            title={t(searching ? "closeSearch" : "search")}
            onClick={() => search(searching ? undefined : "")}
          >
            {searching ? (
              <X className="size-5" aria-hidden="true" />
            ) : (
              <Search className="size-5" aria-hidden="true" />
            )}
          </Button>
        )}
      </div>
      {unavailable ? (
        <p role="alert" className="p-4">
          {t("unavailable")}
        </p>
      ) : (
        <div
          key={clientId}
          className={
            chat
              ? cn("flex min-h-0 min-w-0 flex-1 flex-col", searching && "max-md:[&>form]:hidden")
              : "divide-y"
          }
        >
          {!chat && composer}
          <Feed scope={scope} onDenied={onDenied} query={query} search={search} />
          {chat && composer}
        </div>
      )}
    </Card>
  )
}

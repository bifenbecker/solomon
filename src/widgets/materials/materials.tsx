"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { LockKeyhole } from "lucide-react"
import { useTranslations } from "next-intl"
import { invalidate } from "@/features/offline/storage"
import { api } from "@/shared/api"
import { useActor } from "@/shared/session"
import {
  Button,
  Card,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from "@/shared/ui"
import { Composer } from "./composer"
import { Feed } from "./feed"
import { HistoryShare } from "./history"
import { accessLost, base, type Channels, type Mode } from "./model"

type Props = { caseId: string; mode: Mode; initialClientId?: string }

export function Materials(props: Props) {
  const actor = useActor()
  return (
    <Panel
      key={JSON.stringify([actor.deviceId, props.caseId, props.mode, props.initialClientId])}
      {...props}
    />
  )
}

function Panel({ caseId, mode, initialClientId }: Props) {
  const actor = useActor()
  const t = useTranslations("materials")
  const [dialog, setDialog] = useState(initialClientId ?? "")
  const [drafts] = useState(() => new Map<string, string>())
  const [denied, setDenied] = useState(false)
  const onDenied = useCallback(
    (error: unknown) => {
      drafts.clear()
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
  if (channels.isPending) return <Skeleton className="h-64" />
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
    return <Card>{warning}</Card>
  const { clients, maxFileBytes } = channels.data
  const selected = clients.find((entry) => entry.id === clientId)
  const unavailable = !client && !!clientId && !selected
  const composer =
    selected?.active === false ? (
      <p className="p-4 text-sm text-muted-foreground">{t("readOnly")}</p>
    ) : (
      <Composer scope={scope} maxFileBytes={maxFileBytes} drafts={drafts} onDenied={onDenied} />
    )
  return (
    <Card
      className="overflow-hidden p-0"
      data-unsent={[...drafts].some(([id, value]) => id !== (clientId ?? "") && value) || undefined}
    >
      {channels.isError && warning}
      {channels.data.role === "lead" && <HistoryShare caseId={caseId} />}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3 sm:p-4">
        <p className="flex items-center gap-2 text-sm font-medium text-primary">
          <LockKeyhole className="size-4 shrink-0" aria-hidden="true" />
          {client ? t("lawyers") : clientId ? t("shared") : t("internal")}
        </p>
        {!client && mode !== "notes" && (clients.length > 0 || unavailable) && (
          <Select
            value={dialog ? `client:${dialog}` : "internal"}
            onValueChange={(value) => setDialog(value === "internal" ? "" : value.slice(7))}
          >
            <SelectTrigger aria-label={t("dialog")} className="sm:max-w-80">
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
      {unavailable ? (
        <p role="alert" className="p-4">
          {t("unavailable")}
        </p>
      ) : (
        <div key={clientId} className="divide-y">
          {mode !== "chat" && composer}
          <Feed scope={scope} onDenied={onDenied} />
          {mode === "chat" && composer}
        </div>
      )}
    </Card>
  )
}

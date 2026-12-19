"use client"

import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { KeyRound } from "lucide-react"
import { useTranslations } from "next-intl"
import { api } from "@/shared/api"
import { useActor } from "@/shared/session"
import { Button } from "@/shared/ui"
import { base, share, type Pending } from "./model"

export function HistoryShare({ caseId }: { caseId: string }) {
  const t = useTranslations("materials")
  const actor = useActor()
  const [progress, setProgress] = useState({ done: 0, total: 0, failed: false })
  const path = `${base}/history?${new URLSearchParams({ caseId })}`
  const pending = useQuery({
    queryKey: ["members", "history", actor.deviceId, caseId],
    queryFn: ({ signal }) => api<{ items: Pending[] }>(path, { signal }),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })

  useEffect(() => {
    if (!pending.data || pending.isError || pending.isFetching) return
    const controller = new AbortController()
    const { signal } = controller
    let items = pending.data.items
    const total = items[0]?.remaining ?? 0
    let done = 0
    async function run() {
      setProgress({ done, total, failed: false })
      if (!total) return
      const { recipients } = await import("@/shared/crypto")
      const lawyers = await recipients(caseId)
      let failed = false
      while (items.length) {
        for (const item of items) {
          signal.throwIfAborted()
          try {
            await share(item, caseId, lawyers, signal)
          } catch (error) {
            if (!navigator.onLine || (error instanceof Error && error.message === "recipients_changed"))
              throw error
            failed = true
          }
          signal.throwIfAborted()
          done++
          setProgress({ done, total, failed: false })
        }
        if (done >= total) break
        const after = items[items.length - 1].seq
        items = (await api<{ items: Pending[] }>(`${path}&after=${after}`, { signal })).items
      }
      setProgress({ done: total, total, failed })
    }
    void run().catch(() => {
      if (!signal.aborted) setProgress({ done, total, failed: true })
    })
    return () => controller.abort()
  }, [pending.data, pending.isFetching, pending.isError, path, caseId])

  const error = pending.isError || progress.failed
  if (!error && progress.total === progress.done) return null
  return (
    <div className="my-3 flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 text-sm">
      <KeyRound className="size-4 text-primary" aria-hidden="true" />
      {error ? (
        <>
          <output className="flex-1">{t("shareError")}</output>
          <Button
            size="sm"
            variant="outline"
            disabled={pending.isFetching}
            onClick={() => void pending.refetch()}
          >
            {t("retry")}
          </Button>
        </>
      ) : (
        <>
          <output>{t("sharing", { done: progress.done, total: progress.total })}</output>
          <progress
            aria-label={t("history")}
            className="accent-primary"
            value={progress.done}
            max={progress.total}
          />
        </>
      )}
    </div>
  )
}

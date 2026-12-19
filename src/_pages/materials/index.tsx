"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { ArrowUpRight, FolderOpen } from "lucide-react"
import { useTranslations } from "next-intl"
import type { CaseItem } from "@/entities/case"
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
import { Materials } from "@/widgets/materials"

type Props = { mode: "chat" | "documents"; caseId?: string; clientId?: string }
type Cases = { items: CaseItem[]; nextCursor: string | null }

export function MaterialsPage({ mode, caseId, clientId }: Props) {
  const actor = useActor()
  const t = useTranslations("materials")
  const router = useRouter()
  const cases = useInfiniteQuery({
    queryKey: ["cases", "materials", actor.id],
    queryFn: ({ pageParam, signal }) =>
      api<Cases>(`/api/cases?${new URLSearchParams({ cursor: pageParam, limit: "30" })}`, { signal }),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor,
  })
  const items =
    cases.isError && !cases.isFetchNextPageError
      ? []
      : (cases.data?.pages.flatMap((page) => page.items) ?? [])
  const current = caseId ? items.find((entry) => entry.id === caseId) : items[0]
  const linked = useQuery({
    queryKey: ["cases", "materials", actor.id, caseId],
    queryFn: ({ signal }) => api<CaseItem>(`/api/cases/${encodeURIComponent(caseId ?? "")}`, { signal }),
    enabled: !!caseId && !current && !cases.isPending,
  })
  const selected = current ?? (caseId && !linked.isError ? linked.data : undefined)
  const path = mode === "chat" ? "/chats" : "/documents"
  const selectedId = selected?.id
  useEffect(() => {
    if (!caseId && selectedId)
      router.replace(`${path}?caseId=${encodeURIComponent(selectedId)}`, { scroll: false })
  }, [router, caseId, path, selectedId])
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-primary sm:text-3xl">{t(`title.${mode}`)}</h1>
      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={selected?.id ?? ""}
            onValueChange={(id) => router.push(`${path}?caseId=${encodeURIComponent(id)}`)}
          >
            <SelectTrigger aria-label={t("case")} className="min-w-0 flex-auto sm:max-w-md">
              <SelectValue placeholder={t("case")} />
            </SelectTrigger>
            <SelectContent>
              {(!current && selected ? [selected, ...items] : items).map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  № {entry.number}
                  {entry.court && ` · ${entry.court}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {cases.hasNextPage && (
            <Button
              variant="outline"
              disabled={cases.isFetchingNextPage}
              onClick={() => void cases.fetchNextPage()}
            >
              {cases.isFetchNextPageError ? t("retry") : t("moreCases")}
            </Button>
          )}
        </div>
      )}
      {selected && (
        <Button asChild variant="link" className="h-auto p-0 text-left">
          <Link href={`/cases/${selected.id}`}>
            <FolderOpen aria-hidden="true" />
            <span className="wrap-anywhere">
              {t("openCase")} № {selected.number}
            </span>
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </Button>
      )}
      {cases.isPending || (!current && caseId && linked.isPending) ? (
        <Skeleton className="h-64" />
      ) : selected ? (
        <Materials mode={mode} caseId={selected.id} initialClientId={clientId} />
      ) : (
        <Card className="space-y-3">
          <p>{caseId || cases.isError ? t("loadError") : t("noCases")}</p>
          {cases.isError && (
            <Button variant="outline" onClick={() => void cases.refetch()}>
              {t("retry")}
            </Button>
          )}
          <Button asChild variant="link">
            <Link href="/cases">{t("cases")}</Link>
          </Button>
        </Card>
      )}
    </div>
  )
}

"use client"

import { useRouter } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import type { CaseItem } from "@/entities/case"
import { serializeParties } from "@/entities/case/parties"
import { usePartySearch } from "@/features/cases"
import { api } from "@/shared/api"
import { useActor } from "@/shared/session"
import { ListSkeleton } from "@/shared/ui"
import { LoadError } from "@/widgets/cases/common"
import { CounterpartyList } from "@/widgets/cases/counterparties"

type Page = { items: CaseItem[]; nextCursor: string | null }
const empty: CaseItem[] = []

async function loadCases(signal: AbortSignal) {
  const cases = new Map<string, CaseItem>()
  for (const scope of ["active", "archive"]) {
    const params = new URLSearchParams({ scope, sort: "updated", limit: "100" })
    for (;;) {
      const page = await api<Page>(`/api/cases?${params}`, { signal })
      for (const item of page.items) {
        if (item.parties && item.role !== "client" && !item.deletedAt) cases.set(item.id, item)
      }
      if (!page.nextCursor) break
      params.set("cursor", page.nextCursor)
    }
  }
  return [...cases.values()]
}

export function CounterpartiesPage() {
  const t = useTranslations()
  const actor = useActor()
  const router = useRouter()
  const result = useQuery({
    queryKey: ["cases", "counterparties", actor.id],
    queryFn: ({ signal }) => loadCases(signal),
  })
  const items = result.data ?? empty
  const getParties = usePartySearch(items, result.isSuccess)
  const loading = result.isPending || items.some((item) => getParties(item) === undefined)
  return (
    <section className="mx-auto grid w-full max-w-[736px] grid-cols-1 gap-4 pb-12">
      <h1
        tabIndex={-1}
        className="font-heading text-[32px] leading-tight font-semibold text-primary max-[800px]:text-[26px]"
      >
        {t("shell.counterparties")}
      </h1>
      {result.isError ? (
        <LoadError retry={() => void result.refetch()} />
      ) : loading ? (
        <ListSkeleton variant="cases" />
      ) : (
        <>
          {items.some((item) => getParties(item) === null) && (
            <output className="text-sm text-warning">{t("cases.lockedEdit")}</output>
          )}
          <CounterpartyList
            entries={items.flatMap((item) => {
              const parties = getParties(item)
              return parties
                ? [{ id: item.id, number: item.number, parties: serializeParties(parties) }]
                : []
            })}
            onOpen={(id) => router.push(`/cases/${id}`)}
          />
        </>
      )}
    </section>
  )
}

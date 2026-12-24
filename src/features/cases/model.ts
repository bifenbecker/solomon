"use client"

import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { CaseItem } from "@/entities/case"
import { parseParties, type Party, type PartyData } from "@/entities/case/parties"
import { api, post } from "@/shared/api"
import { useActor } from "@/shared/session"

export type RegistryItem = Pick<
  CaseItem,
  "number" | "court" | "judge" | "category" | "stage" | "proceeding" | "nextHearing" | "updatedAt"
> & { participants?: Party[] }

export { isNumber } from "@/shared/case-number"

export function useCase(id: string) {
  const actor = useActor()
  const query = useQuery({
    queryKey: ["cases", "detail", actor.deviceId, id],
    queryFn: async ({ signal }) => {
      try {
        return await api<CaseItem>(`/api/cases/${encodeURIComponent(id)}`, { signal })
      } catch (error) {
        if (error instanceof TypeError || (error instanceof Error && error.message === "internal"))
          throw error
        return null
      }
    },
    retry: false,
    gcTime: 0,
  })
  return {
    data: query.data ?? undefined,
    isError: query.isError || query.data === null,
    refetch: query.refetch,
  }
}

export function useInvalidation() {
  const client = useQueryClient()
  return (...topics: string[]) =>
    Promise.all(topics.map((topic) => client.invalidateQueries({ queryKey: [topic] })))
}

type CaseAction = "archive" | "unarchive" | "trash" | "restore"

export function useChangeCase(id: string) {
  const refresh = useInvalidation()
  return useMutation({
    mutationFn: (action: CaseAction) => post(`/api/cases/${id}`, { action }, "PATCH"),
    onSuccess: () => {
      void refresh("cases", "calendar", "members")
    },
  })
}

export function syncCase(caseId: string, preview?: RegistryItem) {
  const choice = preview?.court ? { court: preview.court, proceeding: preview.proceeding } : undefined
  return post<{ status: "missing" | "ambiguous" | "updated" | "unchanged"; sourceAt: string | null }>(
    "/api/registry/sync",
    { caseId, choice },
  )
}

type PartySource = Pick<CaseItem, "id" | "parties">

async function decrypt({ id, parties }: PartySource) {
  if (!parties) return ""
  try {
    const { open } = await import("@/shared/crypto")
    return await open(parties, `parties:${id}`)
  } catch {
    return null
  }
}

export function useParties({ id, parties }: PartySource) {
  const [result, setResult] = useState<{ id: string; cipher: string; text: string | null }>()
  useEffect(() => {
    if (!parties) return
    let active = true
    void decrypt({ id, parties }).then((text) => {
      if (active) setResult({ id, cipher: parties, text })
    })
    return () => {
      active = false
    }
  }, [id, parties])
  if (!parties) return ""
  return result?.id === id && result.cipher === parties ? result.text : undefined
}

export function usePartySearch(items: CaseItem[], enabled: boolean) {
  const activeItems = enabled ? items : null
  const [previousItems, setPreviousItems] = useState(activeItems)
  const [results, setResults] = useState(
    new Map<string, { cipher: string; parties: PartyData | null }>(),
  )
  if (previousItems !== activeItems) {
    setPreviousItems(activeItems)
    if (results.size) {
      const current = new Map(activeItems?.map((item) => [item.id, item.parties]))
      const retained = new Map([...results].filter(([id, data]) => current.get(id) === data.cipher))
      if (retained.size !== results.size) setResults(retained)
    }
  }
  useEffect(() => {
    if (!enabled) return
    let active = true
    const batch = items
      .filter((item) => item.parties && results.get(item.id)?.cipher !== item.parties)
      .slice(0, 8)
    if (!batch.length) return
    void Promise.all(batch.map(decrypt)).then((values) => {
      if (!active) return
      const next = new Map(results)
      batch.forEach((item, index) => {
        const text = values[index]
        next.set(item.id, { cipher: item.parties!, parties: text === null ? null : parseParties(text) })
      })
      setResults(next)
    })
    return () => {
      active = false
    }
  }, [items, enabled, results])
  return (item: CaseItem) => {
    if (!item.parties) return ""
    const data = results.get(item.id)
    return data?.cipher === item.parties ? data.parties : undefined
  }
}

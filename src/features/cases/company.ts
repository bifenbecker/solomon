"use client"

import { useEffect, useRef } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import type { CaseItem } from "@/entities/case"
import { company, companyCode, type Company } from "@/entities/case/company"
import { companyCodes, parseParties, updateCompanies } from "@/entities/case/parties"
import { ApiProblem, post } from "@/shared/api"

export async function lookupCompany(code: string) {
  const result = company.parse(await post("/api/companies/lookup", { code: companyCode.parse(code) }))
  if (result.code !== code) throw new Error("company_mismatch")
  return result
}

export function useCompanySync({ id, role, deletedAt, updatedAt }: CaseItem, text?: string | null) {
  const cache = useQueryClient()
  const t = useTranslations("cases")
  const manual = useRef<(code: string) => void>(null)

  useEffect(() => {
    if (!text || role === "client" || deletedAt) return
    const data = parseParties(text)
    if (!data.items.some((party) => party.code)) return
    let active = true
    let running = false
    const available = () => active && navigator.onLine && !document.hidden

    async function sync(requested?: string) {
      if (running || !available()) {
        if (requested) toast.info(t(running ? "companyUi.loading" : "companyUi.unavailable"))
        return
      }
      const codes = companyCodes(data.items, requested)
      if (!codes.size) return
      running = true
      try {
        const results = new Map<string, Company>()
        for (const code of codes) {
          if (!available()) return
          try {
            results.set(code, await lookupCompany(code))
          } catch (error) {
            if (requested) throw error
            if (!(error instanceof ApiProblem) || error.status !== 404) break
          }
        }
        if (!available() || !results.size) return
        const next = updateCompanies(data, results)
        if (next) {
          if (next.length > 12000) {
            toast.error(t("partyUi.limit"))
            return
          }
          const { seal, recipients } = await import("@/shared/crypto")
          const parties = await seal(next, `parties:${id}`, await recipients(id))
          if (!available()) return
          await post(`/api/cases/${id}`, { parties, updatedAt }, "PATCH")
          void cache.invalidateQueries({ queryKey: ["cases"] })
        }
        if (requested && available()) toast.success(t(next ? "synced" : "companyUi.cached"))
      } catch {
        if (requested && available()) toast.error(t("companyUi.unavailable"))
      } finally {
        running = false
      }
    }

    const check = () => void sync()
    manual.current = (code) => void sync(code)
    const start = window.setTimeout(check, 500)
    const timer = window.setInterval(check, 3600000)
    window.addEventListener("online", check)
    return () => {
      active = false
      manual.current = null
      window.clearTimeout(start)
      window.clearInterval(timer)
      window.removeEventListener("online", check)
    }
  }, [cache, deletedAt, id, role, t, text, updatedAt])

  return (code: string) => manual.current?.(code)
}

"use client"

import { useEffect, useRef } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import type { CaseItem } from "@/entities/case"
import { company, companyCode, type Company } from "@/entities/case/company"
import { companyCodes, parseParties, partiesLimit, updateCompanies } from "@/entities/case/parties"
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
  const missing = useRef(new Map<string, number>())
  const retryAt = useRef(0)

  useEffect(() => {
    if (!text || role === "client" || deletedAt) return
    const data = parseParties(text)
    if (!data.items.some((party) => party.code)) return
    let active = true
    let running = false
    let stale = false
    let retry: number | undefined
    const available = () => active && navigator.onLine && !document.hidden

    function scheduleRetry() {
      window.clearTimeout(retry)
      retry = window.setTimeout(check, retryAt.current - Date.now())
    }

    async function sync(requested?: string) {
      if (!requested && retryAt.current > Date.now()) return scheduleRetry()
      if (running || !available()) {
        if (requested) toast.info(t(running ? "companyUi.loading" : "companyUi.unavailable"))
        return
      }
      if (stale) return cache.invalidateQueries({ queryKey: ["cases"] })
      const codes = companyCodes(data.items, requested)
      for (const [code, until] of missing.current) {
        if (until <= Date.now()) missing.current.delete(code)
      }
      if (!codes.size) return
      running = true
      try {
        const results = new Map<string, Company>()
        for (const code of codes) {
          if (!available()) return
          if (!requested && missing.current.has(code)) continue
          try {
            results.set(code, await lookupCompany(code))
            missing.current.delete(code)
          } catch (error) {
            if (!active) return
            if (error instanceof ApiProblem && error.status === 429) {
              retryAt.current = Date.now() + 310_000
              scheduleRetry()
            }
            if (requested) throw error
            if (!(error instanceof ApiProblem) || error.status !== 404) break
            missing.current.set(code, Date.now() + 3_600_000)
          }
        }
        if (!available() || !results.size) return
        const next = updateCompanies(data, results)
        if (next) {
          if (next.length > partiesLimit) {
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
      } catch (error) {
        if (error instanceof ApiProblem && error.status === 409 && error.code === "case_changed") {
          stale = true
          retryAt.current = Math.max(retryAt.current, Date.now() + 5_000)
          void cache.invalidateQueries({ queryKey: ["cases"] })
        }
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
      window.clearTimeout(retry)
      window.clearInterval(timer)
      window.removeEventListener("online", check)
    }
  }, [cache, deletedAt, id, role, t, text, updatedAt])

  return (code: string) => manual.current?.(code)
}

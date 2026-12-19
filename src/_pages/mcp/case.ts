import type { CaseItem } from "@/entities/case"

export type CaseSummary = Pick<CaseItem, "number" | "court" | "proceeding"> & { caseId: string }

export function caseDetails({ court, proceeding, caseId }: CaseSummary) {
  return [court, proceeding, `ID ${caseId}`].filter(Boolean).join(" · ")
}

export function caseLabel(item: CaseSummary) {
  return `№ ${item.number} · ${caseDetails(item)}`
}

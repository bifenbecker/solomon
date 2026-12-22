import type { CaseItem } from "./index"

export function publicCaseFields(item: CaseItem) {
  const keys =
    item.role === "client"
      ? (["court"] as const)
      : (["court", "proceeding", "judge", "category", "stage"] as const)
  return keys.filter((key) => item[key])
}

import { format } from "date-fns"
import { useSyncExternalStore } from "react"

export type CalendarEvent = {
  id: string
  caseId: string | null
  caseNumber: string | null
  userId: string | null
  kind: "personal" | "hearing" | "deadline"
  startsAt: string
  title: string
  room: string
  court: string
  source: "registry" | "manual" | "mcp"
  reminders: number[]
  updatedAt: string
  editable: boolean
}

export const dayKey = (date: Date) => format(date, "yyyy-MM-dd")

function subscribe(refresh: () => void) {
  window.addEventListener("focus", refresh)
  document.addEventListener("visibilitychange", refresh)
  return () => {
    window.removeEventListener("focus", refresh)
    document.removeEventListener("visibilitychange", refresh)
  }
}

export function useDeviceZone() {
  return useSyncExternalStore(
    subscribe,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => null,
  )
}

export function possibleTimes(date: string, time: string) {
  const text = `${date}T${time}`
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(text)) return []
  const local = new Date(text)
  const pattern = "yyyy-MM-dd'T'HH:mm"
  if (!Number.isFinite(local.getTime()) || format(local, pattern) !== text) return []
  const next = new Date(local.getTime() + 86400000)
  const change = next.getTimezoneOffset() - local.getTimezoneOffset()
  if (change <= 0) return [local]
  const later = new Date(local.getTime() + change * 60000)
  return format(later, pattern) === text ? [local, later] : [local]
}

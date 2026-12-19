import { TZDate } from "@date-fns/tz"
import { format } from "date-fns"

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

export const zone = "Europe/Kyiv"
export const kyiv = (value: string | Date) => new TZDate(new Date(value).getTime(), zone)
export const dayKey = (date: Date) => format(date, "yyyy-MM-dd")

export function possibleTimes(date: string, time: string) {
  const text = `${date}T${time}`
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(text)) return []
  const [year, month, day, hour, minute] = text.split(/[-T:]/).map(Number)
  const local = new TZDate(year, month - 1, day, hour, minute, zone)
  return [-1, 0, 1]
    .map((offset) => new TZDate(local.getTime() + offset * 3600000, zone))
    .filter(
      (option) => Number.isFinite(option.getTime()) && format(option, "yyyy-MM-dd'T'HH:mm") === text,
    )
}

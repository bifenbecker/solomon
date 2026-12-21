import ru from "../../messages/ru/calendar.json" with { type: "json" }
import uk from "../../messages/uk/calendar.json" with { type: "json" }

const messages = { ru, uk }
const dateOptions = {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Kyiv",
} as const
const dates = {
  ru: new Intl.DateTimeFormat("ru", dateOptions),
  uk: new Intl.DateTimeFormat("uk", dateOptions),
}

export type Notice = {
  kind: string
  detail: string | null
  href: string
  eventKind: "hearing" | "deadline" | "personal" | null
  startsAt: Date | null
}

// Only translated labels and the scheduled time may appear on the lock screen.
export function describeNotice(item: Notice, locale: keyof typeof messages) {
  const calendar = messages[locale]
  const key =
    item.kind === "message" && item.href.startsWith("/documents?")
      ? "document"
      : (item.detail ?? item.kind)
  const label = Object.hasOwn(calendar.notice, key) ? (key as keyof typeof calendar.notice) : "other"
  const title =
    item.eventKind && item.startsAt
      ? `${calendar[item.eventKind]} · ${dates[locale].format(item.startsAt)}`
      : calendar.notice[label]
  return { label, title }
}

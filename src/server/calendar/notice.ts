import ru from "../../messages/ru/calendar.json" with { type: "json" }
import uk from "../../messages/uk/calendar.json" with { type: "json" }

const messages = { ru, uk }

export type Notice = {
  kind: string
  detail: string | null
  href: string
  eventKind: "hearing" | "deadline" | "personal" | null
  startsAt: Date | null
}

// Only translated labels and the scheduled time may appear on the lock screen.
export function describeNotice(item: Notice, locale: keyof typeof messages, timeZone?: string) {
  const calendar = messages[locale]
  if (timeZone && item.kind === "registry_failure") {
    return { label: "other", title: calendar.notice.other }
  }
  const key =
    item.kind === "message" && item.href.startsWith("/documents?")
      ? "document"
      : (item.detail ?? item.kind)
  const label = Object.hasOwn(calendar.notice, key) ? (key as keyof typeof calendar.notice) : "other"
  let title = item.eventKind && item.startsAt ? calendar[item.eventKind] : calendar.notice[label]
  if (item.eventKind && item.startsAt && timeZone) {
    const date = item.startsAt.toLocaleString(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    })
    title += ` · ${date}`
  }
  return { label, title }
}

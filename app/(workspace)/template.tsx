import { cookies, headers } from "next/headers"
import { NextIntlClientProvider } from "next-intl"
export default async function Template({ children }: { children: React.ReactNode }) {
  const locale = (await cookies()).get("locale")?.value === "ru" ? "ru" : "uk"
  const section = (await headers()).get("x-section") ?? ""
  const sections: Record<string, string[]> = {
    cases: ["cases", "materials"],
    chats: ["cases", "materials"],
    documents: ["cases", "materials"],
    calendar: ["calendar"],
    notifications: ["calendar"],
    registry: ["registry"],
    mcp: ["mcp"],
    settings: ["auth", "offline", "devices", "calendar"],
  }
  const names = ["common", "shell", ...(Object.hasOwn(sections, section) ? sections[section] : [])]
  const messages = await Promise.all(
    names.map(async (name) => [
      name,
      (await import(`../../src/messages/${locale}/${name}.json`)).default,
    ]),
  )
  return (
    <NextIntlClientProvider
      locale={locale}
      timeZone="Europe/Kyiv"
      messages={Object.fromEntries(messages)}
    >
      {children}
    </NextIntlClientProvider>
  )
}

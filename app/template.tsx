import { cookies, headers } from "next/headers"
import { NextIntlClientProvider } from "next-intl"

export default async function Template({ children }: { children: React.ReactNode }) {
  const locale = (await cookies()).get("locale")?.value === "ru" ? "ru" : "uk"
  const section = (await headers()).get("x-section") ?? ""
  const sections: Record<string, string[]> = {
    "": ["auth"],
    login: ["auth"],
    register: ["auth"],
    devices: ["auth", "devices"],
    invite: ["cases"],
    offline: ["offline"],
  }
  if (!Object.hasOwn(sections, section)) return children
  const namespaces = new Set(["common", "shell", ...sections[section]])
  const messages = await Promise.all(
    [...namespaces].map(async (name) => [
      name,
      (await import(`../src/messages/${locale}/${name}.json`)).default,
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

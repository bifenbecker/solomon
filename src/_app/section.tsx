import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages, getTranslations } from "next-intl/server"

type Namespace = "auth" | "cases" | "materials" | "calendar" | "registry" | "mcp" | "devices" | "offline"

export function title(key: keyof typeof import("../messages/uk/shell.json")) {
  return async function generateMetadata() {
    const t = await getTranslations("shell")
    return { title: t(key) }
  }
}

export function section(...names: Namespace[]) {
  return async function SectionLayout({ children }: { children: React.ReactNode }) {
    const locale = await getLocale()
    const [base, ...sections] = await Promise.all([
      getMessages(),
      ...names.map(async (name) => [name, (await import(`../messages/${locale}/${name}.json`)).default]),
    ])
    return (
      <NextIntlClientProvider messages={{ ...base, ...Object.fromEntries(sections) }}>
        {children}
      </NextIntlClientProvider>
    )
  }
}

import type { Metadata, Viewport } from "next"
import { cookies } from "next/headers"
import { NextIntlClientProvider } from "next-intl"
import { Providers } from "@/_app/providers"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: "Соломон Суд", template: "%s · Соломон Суд" },
  appleWebApp: { capable: true, title: "Соломон" },
  icons: { icon: "/mark.svg", apple: "/icon-192.png" },
  robots: { index: false, follow: false },
}
export const viewport: Viewport = {
  themeColor: "#193B60",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const locale = (await cookies()).get("locale")?.value === "ru" ? "ru" : "uk"
  const [common, shell] = await Promise.all([
    import(`../src/messages/${locale}/common.json`),
    import(`../src/messages/${locale}/shell.json`),
  ])
  return (
    <html lang={locale}>
      <body>
        <NextIntlClientProvider
          locale={locale}
          timeZone="Europe/Kyiv"
          messages={{ common: common.default, shell: shell.default }}
        >
          <Providers>{children}</Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}

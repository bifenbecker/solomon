import type { Metadata, Viewport } from "next"
import { getLocale } from "next-intl/server"
import { NextIntlClientProvider } from "next-intl"
import { OfflineInstaller } from "@/features/offline/installer"
import "./globals.css"

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  return {
    title: { default: "Соломон Суд", template: "%s · Соломон Суд" },
    description:
      locale === "uk"
        ? "Робочий простір адвоката та клієнта: судові справи, календар засідань, листування й документи."
        : "Рабочее пространство адвоката и клиента: судебные дела, календарь заседаний, переписка и документы.",
    appleWebApp: { capable: true, title: "Соломон" },
    icons: { icon: "/mark.svg", apple: "/icon-192.png" },
    robots: { index: false, follow: false },
  }
}
export const viewport: Viewport = {
  themeColor: "#193B60",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale()
  return (
    <html lang={locale}>
      <head>
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
      </head>
      <body>
        <OfflineInstaller />
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  )
}

import type { Metadata, Viewport } from "next"
import { getLocale } from "next-intl/server"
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
  const locale = await getLocale()
  return (
    <html lang={locale}>
      <body>
        <NextIntlClientProvider>
          <Providers>{children}</Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}

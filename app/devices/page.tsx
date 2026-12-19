import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { DevicesPage } from "@/_pages/devices"
import { getUser } from "@/server/auth"
import { getDeviceState } from "@/server/devices"

export default async function Page() {
  const request = await headers()
  const user = await getUser(request)
  if (!user) redirect("/login")
  const locale = (await cookies()).get("locale")?.value === "ru" ? "ru" : "uk"
  const [initial, devices, shell] = await Promise.all([
    getDeviceState(request, user.id),
    import(`../../src/messages/${locale}/devices.json`),
    import(`../../src/messages/${locale}/shell.json`),
  ])
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{ devices: devices.default, shell: shell.default }}
    >
      <DevicesPage key={user.id} initial={initial} name={user.name} />
    </NextIntlClientProvider>
  )
}

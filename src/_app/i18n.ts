import { cookies } from "next/headers"
import { getRequestConfig } from "next-intl/server"

export default getRequestConfig(async () => {
  const locale = (await cookies()).get("locale")?.value === "ru" ? "ru" : "uk"
  const [common, shell] = await Promise.all([
    import(`../messages/${locale}/common.json`),
    import(`../messages/${locale}/shell.json`),
  ])
  return { locale, timeZone: "Europe/Kyiv", messages: { common: common.default, shell: shell.default } }
})

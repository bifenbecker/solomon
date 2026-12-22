import { cookies } from "next/headers"
import { getRequestConfig } from "next-intl/server"

export default getRequestConfig(async () => {
  const locale = (await cookies()).get("locale")?.value === "ru" ? "ru" : "uk"
  const [common, shell, auth] = await Promise.all([
    import(`../messages/${locale}/common.json`),
    import(`../messages/${locale}/shell.json`),
    import(`../messages/${locale}/auth.json`),
  ])
  return {
    locale,
    timeZone: "UTC",
    messages: { common: common.default, shell: shell.default, auth: auth.default },
  }
})

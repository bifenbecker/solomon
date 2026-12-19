import { getTranslations } from "next-intl/server"
import Link from "next/link"
import { workspaceActor } from "@/_app/actor"
import { AuthSettings } from "@/features/auth"
import { Button } from "@/shared/ui"

export default async function Page() {
  const actor = await workspaceActor()
  const t = await getTranslations("common")
  return (
    <main className="mx-auto max-w-xl space-y-5 p-5">
      <h1 className="text-3xl">{actor.name}</h1>
      <Button asChild>
        <Link href="/cases">{t("cases")}</Link>
      </Button>
      <Button asChild>
        <Link href="/devices">{t("devices")}</Link>
      </Button>
      <AuthSettings />
    </main>
  )
}

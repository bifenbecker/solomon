import { redirect } from "next/navigation"
import { workspaceActor } from "@/_app/actor"
import { today } from "@/server/today"
import { Today } from "@/_pages/today"
import { title } from "@/_app/section"

export const generateMetadata = title("today")

export default async function Page() {
  const actor = await workspaceActor()
  if (!actor.lawyer) redirect("/cases")
  return <Today initial={await today(actor)} />
}

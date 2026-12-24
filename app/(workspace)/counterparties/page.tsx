import { redirect } from "next/navigation"
import { workspaceActor } from "@/_app/actor"
import { CounterpartiesPage } from "@/_pages/cases/counterparties"

export default async function Page() {
  const actor = await workspaceActor()
  if (!actor.lawyer) redirect("/cases")
  return <CounterpartiesPage />
}

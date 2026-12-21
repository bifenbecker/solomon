import { Suspense } from "react"
import { workspaceActor } from "@/_app/actor"
import { Workspace } from "@/_app/workspace"
import { Providers } from "@/_app/providers"
import { CabinetLoader } from "@/shared/ui/loading"

export default async function Layout({ children }: { children: React.ReactNode }) {
  const actor = await workspaceActor()
  return (
    <Suspense fallback={<CabinetLoader />}>
      <Providers key={`${actor.id}:${actor.deviceId}`}>
        <Workspace actor={actor}>{children}</Workspace>
      </Providers>
    </Suspense>
  )
}

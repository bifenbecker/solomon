import { workspaceActor } from "@/_app/actor"
import { Workspace } from "@/_app/workspace"
import { Providers } from "@/_app/providers"
export default async function Layout({ children }: { children: React.ReactNode }) {
  const actor = await workspaceActor()
  return (
    <Providers>
      <Workspace actor={actor}>{children}</Workspace>
    </Providers>
  )
}

import { workspaceActor } from "@/_app/actor"
import { Workspace } from "@/_app/workspace"
export default async function Layout({ children }: { children: React.ReactNode }) {
  const actor = await workspaceActor()
  return <Workspace actor={actor}>{children}</Workspace>
}

import { McpPage } from "@/_pages/mcp"
import { getConfig } from "@/server/config"

export default function Page() {
  return <McpPage origin={getConfig().origin} />
}

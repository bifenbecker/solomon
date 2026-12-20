import { cp, readFile } from "node:fs/promises"
import { stripTypeScriptTypes } from "node:module"
import nft from "next/dist/compiled/@vercel/nft/index.js"

const { fileList, warnings } = await nft.nodeFileTrace(["src/server/worker.ts", "scripts/migrate.mjs"], {
  async readFile(path) {
    try {
      const source = await readFile(path, "utf8")
      return path.endsWith(".ts") ? stripTypeScriptTypes(source) : source
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR") return null
      throw error
    }
  },
})
for (const warning of warnings) {
  if (
    !/^Failed to resolve dependency "(pg-native|cloudflare:sockets|kerberos|supports-color)"/.test(
      warning.message,
    )
  )
    throw warning
}
for (const file of fileList) await cp(file, `.next/standalone/${file}`, { force: false })

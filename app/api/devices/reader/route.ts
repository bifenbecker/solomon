import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { publicRoute } from "@/server/http"

export const GET = publicRoute(async () => {
  const wasm = await readFile(
    join(process.cwd(), "node_modules/zxing-wasm/dist/reader/zxing_reader.wasm"),
  )
  return new Response(new Uint8Array(wasm), { headers: { "Content-Type": "application/wasm" } })
})

import { query } from "@/server/db"
export async function GET() {
  await query("SELECT 1")
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
}

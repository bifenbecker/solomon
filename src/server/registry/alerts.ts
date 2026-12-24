import type { PoolClient } from "pg"

export async function registryAlerts(client: PoolClient, failed: boolean) {
  if (failed) {
    await client.query(
      `INSERT INTO notifications(user_id,kind,href,dedupe)
       SELECT id,'registry_failure','/registry','registry_failure:'||id FROM "user"
       WHERE lawyer ON CONFLICT(dedupe) DO NOTHING`,
    )
  } else {
    await client.query(
      `UPDATE notifications SET read_at=coalesce(read_at,now()),dedupe=NULL
       WHERE kind='registry_failure' AND dedupe IS NOT NULL`,
    )
  }
}

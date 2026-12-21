import { randomUUID } from "node:crypto"
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { getConfig } from "../config.ts"
import { query } from "../db.ts"
import { HttpError } from "../errors.ts"

let client: S3Client | undefined

function getStorage() {
  const { endpoint, region, bucket, accessKeyId, secretAccessKey } = getConfig().s3
  client ??= new S3Client({
    endpoint,
    region,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
  })
  return { client, bucket }
}

export async function upload(bytes: Uint8Array) {
  const { client, bucket } = getStorage()
  const key = `materials/${randomUUID()}`
  await query("INSERT INTO material_cleanup (object_key,due_at) VALUES ($1,now()+interval '1 day')", [
    key,
  ])
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ContentType: "application/octet-stream",
    }),
  )
  return key
}

export async function download(key: string) {
  const { client, bucket } = getStorage()
  const { Body } = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
  if (!Body) throw new HttpError(404, "not_found")
  return new Response(Body.transformToWebStream(), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="encrypted.pgp"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  })
}

export async function purgeObjects() {
  const rows = await query<{ object_key: string }>(
    `UPDATE material_cleanup SET due_at=now()+interval '10 minutes'
     WHERE object_key IN (SELECT object_key FROM material_cleanup WHERE due_at<=now()
       ORDER BY due_at LIMIT 100 FOR UPDATE SKIP LOCKED)
     RETURNING object_key`,
  )
  for (const { object_key } of rows) {
    const { client, bucket } = getStorage()
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: object_key }))
    await query("DELETE FROM material_cleanup WHERE object_key=$1", [object_key])
  }
}

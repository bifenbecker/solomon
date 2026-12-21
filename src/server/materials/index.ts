import { z } from "zod"
import { recordId } from "../../shared/record-id.ts"
import { limit } from "../auth/limits.ts"
import { authorize, type Actor } from "../access.ts"
import { getConfig } from "../config.ts"
import { query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"
import { body } from "../http.ts"
import { download, upload } from "./storage.ts"

export { purgeObjects } from "./storage.ts"

const userId = z.string().min(1).max(128)
const scope = z.object({
  caseId: z.uuid(),
  kind: z.enum(["chat", "documents", "notes"]),
  clientId: userId.optional(),
})
const envelope = scope
  .extend({
    id: z.uuid(),
    nonce: z.uuid().optional(),
    cipher: z
      .string()
      .max(512 * 1024)
      .startsWith("-----BEGIN PGP MESSAGE-----")
      .regex(/-----END PGP MESSAGE-----\s*$/),
    deviceIds: z.array(userId).min(1).max(300),
  })
  .strict()
type Envelope = z.infer<typeof envelope>
const cursor = z
  .string()
  .regex(/^\d{1,18}$/)
  .optional()
const trusted = `d.approved_at IS NOT NULL AND d.revoked_at IS NULL
  AND (d.last_seen_at >= now()-interval '45 days' OR d.id=(
    SELECT id FROM devices WHERE user_id=d.user_id AND approved_at IS NOT NULL AND revoked_at IS NULL
      ORDER BY last_seen_at DESC,id LIMIT 1))`
const page = scope.extend({ before: cursor, id: z.uuid().optional() })
const receipt = z.object({
  caseId: z.uuid(),
  ids: z.array(z.uuid()).min(1).max(100),
  read: z.boolean(),
})

async function checkDevice(q: typeof query, actor: Actor) {
  const [device] = await q(
    `SELECT 1 FROM devices WHERE user_id=$1 AND id=$2
    AND approved_at IS NOT NULL AND revoked_at IS NULL FOR SHARE`,
    [actor.id, actor.deviceId],
  )
  if (!device) throw new HttpError(403, "revoked")
}

async function access(q: typeof query, actor: Actor, caseId: string) {
  const role = await authorize(actor, caseId, "chat", q)
  await checkDevice(q, actor)
  return role
}

export async function channels(actor: Actor, input: unknown) {
  const caseId = z.uuid().parse(input)
  return transaction(async (q) => {
    const role = await access(q, actor, caseId)
    const clients =
      role === "client"
        ? []
        : await q(
            `
      SELECT u.id,u.name,active.user_id IS NOT NULL AS active
      FROM (
        SELECT user_id FROM members WHERE case_id=$1 AND role='client'
        UNION SELECT client_id FROM materials WHERE case_id=$1 AND client_id IS NOT NULL
      ) c JOIN "user" u ON u.id=c.user_id
      LEFT JOIN members active ON active.case_id=$1 AND active.user_id=c.user_id AND active.role='client'
      ORDER BY active.user_id IS NULL,u.name,u.id`,
            [caseId],
          )
    return { role, clients, maxFileBytes: getConfig().maxFileBytes }
  })
}

const visible = `m.case_id=$1 AND (me.role<>'client' OR (
  m.client_id=me.user_id AND m.kind<>'notes' AND m.created_at>=me.joined_at))`
const membership = "JOIN members me ON me.case_id=m.case_id AND me.user_id=$2"
const fields = `m.id,m.seq,m.case_id AS "caseId",m.client_id AS "clientId",m.kind,
  m.author_id AS "authorId",m.created_at AS at,m.object_key IS NOT NULL AS attachment,
  CASE WHEN me.role='client' THEN m.cipher ELSE coalesce(m.shared_cipher,m.cipher) END AS cipher`

export async function list(actor: Actor, input: unknown) {
  const { caseId, clientId, kind, before, id } = page.parse(input)
  return transaction(async (q) => {
    const role = await access(q, actor, caseId)
    if (role === "client" && (clientId !== actor.id || kind === "notes")) {
      throw new HttpError(403, "forbidden")
    }
    const rows = await q<{ seq: string }>(
      `
      SELECT ${fields},u.name AS author,
        CASE WHEN m.author_id=$2 THEN
          (SELECT max(CASE WHEN r.read_at IS NOT NULL THEN 2 ELSE 1 END)
            FROM material_receipts r WHERE r.material_id=m.id)
        ELSE (SELECT CASE WHEN r.read_at IS NOT NULL THEN 2 ELSE 1 END
            FROM material_receipts r WHERE r.material_id=m.id AND r.user_id=$2)
        END AS status
      FROM materials m ${membership} JOIN "user" u ON u.id=m.author_id
      WHERE ${visible} AND m.client_id IS NOT DISTINCT FROM $3
        AND (m.kind=$4 OR ($4='documents' AND m.object_key IS NOT NULL))
        AND ($5::bigint IS NULL OR m.seq<$5)
        AND ($6::text IS NULL OR m.id=$6)
      ORDER BY m.seq DESC LIMIT 31`,
      [caseId, actor.id, clientId, kind, before, id],
    )
    return { items: rows.slice(0, 30), next: rows.length > 30 ? rows[29].seq : null }
  })
}

export async function file(actor: Actor, input: unknown) {
  const { caseId, id } = z.object({ caseId: z.uuid(), id: z.uuid() }).parse(input)
  const key = await transaction(async (q) => {
    await access(q, actor, caseId)
    const [row] = await q<{ key: string | null }>(
      `
      SELECT CASE WHEN me.role='client' THEN m.object_key ELSE coalesce(m.shared_object_key,m.object_key) END AS key
      FROM materials m ${membership} WHERE ${visible} AND m.id=$3`,
      [caseId, actor.id, id],
    )
    if (!row?.key) throw new HttpError(404, "not_found")
    return row.key
  })
  return download(key)
}

export async function acknowledge(actor: Actor, input: unknown) {
  const { caseId, ids, read } = receipt.parse(input)
  return transaction(async (q) => {
    await access(q, actor, caseId)
    await q(
      `WITH changed AS (
      INSERT INTO material_receipts (material_id,user_id,read_at)
      SELECT m.id,$2,CASE WHEN $4 THEN now() END FROM materials m ${membership}
      WHERE ${visible} AND m.kind='chat' AND m.id=ANY($3) AND m.author_id<>$2
      ORDER BY m.id
      ON CONFLICT (material_id,user_id) DO UPDATE SET read_at=now()
        WHERE $4 AND material_receipts.read_at IS NULL
      RETURNING material_id
    )
    SELECT pg_notify('solomon',json_build_object('user',a.user_id,'topic','materials')::text)
    FROM changed JOIN materials m ON m.id=material_id
    JOIN members a ON a.case_id=m.case_id AND a.user_id=m.author_id
    WHERE a.role<>'client' OR (a.user_id=m.client_id AND m.created_at>=a.joined_at)
    GROUP BY a.user_id`,
      [caseId, actor.id, ids, read],
    )
    return { ok: true }
  })
}

export async function history(actor: Actor, input: unknown) {
  const { caseId, after } = z.object({ caseId: z.uuid(), after: cursor }).parse(input)
  return transaction(async (q) => {
    if ((await access(q, actor, caseId)) !== "lead") throw new HttpError(403, "forbidden")
    const items = await q(
      `
      SELECT ${fields},count(*) OVER ()::integer AS remaining
      FROM materials m ${membership}
      WHERE m.case_id=$1 AND m.seq>$3 AND NOT (
        (CASE WHEN m.shared_cipher IS NULL THEN m.device_ids ELSE m.shared_device_ids END) @> ARRAY(
        SELECT d.id FROM members a JOIN devices d ON d.user_id=a.user_id
        WHERE a.case_id=$1 AND a.role<>'client' AND ${trusted}
      )) ORDER BY m.seq LIMIT 8`,
      [caseId, actor.id, after ?? "0"],
    )
    return { items }
  })
}

async function payload(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) {
    return { data: envelope.parse(await body(req)), bytes: null }
  }
  const config = getConfig()
  const length = Number(req.headers.get("content-length"))
  if (!length || length > config.maxFileBytes + 2 * 1024 * 1024) throw new HttpError(413, "too_large")
  const form = await req.formData()
  const attachment = form.get("file")
  const json = form.get("payload")
  if (!(attachment instanceof File) || typeof json !== "string")
    throw new HttpError(400, "invalid_input")
  if (attachment.size > config.maxFileBytes + 1024 * 1024) throw new HttpError(413, "too_large")
  const data = envelope.parse(await body(new Request(req.url, { method: "POST", body: json })))
  return { data, bytes: new Uint8Array(await attachment.arrayBuffer()) }
}

async function checkEncryption(data: Envelope, bytes: Uint8Array | null, keys: string[]) {
  if ((data.kind === "notes" && (bytes || data.clientId)) || (data.kind === "documents" && !bytes)) {
    throw new HttpError(400, "invalid_input")
  }
  const { readMessage, readKey, enums } = await import("openpgp")
  try {
    const expected = await Promise.all(
      keys.map(async (armoredKey) => {
        const key = await readKey({ armoredKey })
        return key.subkeys[0].getKeyID().toHex()
      }),
    )
    expected.sort()
    const messages = [
      await readMessage({ armoredMessage: data.cipher }),
      bytes && (await readMessage({ binaryMessage: bytes })),
    ]
    for (const message of messages) {
      if (!message) continue
      const ids = message
        .getEncryptionKeyIDs()
        .map((key) => key.toHex())
        .sort()
      if (
        message.packets.length !== ids.length + 1 ||
        message.packets.filterByTag(enums.packet.symEncryptedIntegrityProtectedData).length !== 1 ||
        ids.length !== expected.length ||
        ids.some((id, index) => id !== expected[index])
      ) {
        throw new HttpError(400, "invalid_cipher")
      }
    }
  } catch {
    throw new HttpError(400, "invalid_cipher")
  }
}

async function audience(q: typeof query, actor: Actor, data: Envelope, sharing: boolean) {
  const role = await authorize(actor, data.caseId, "chat", q)
  if ((sharing && role !== "lead") || (role === "client" && data.clientId !== actor.id)) {
    throw new HttpError(403, "forbidden")
  }
  const client = sharing ? null : data.clientId
  const members = await q<{ user_id: string; role: string }>(
    `
    SELECT m.user_id,m.role FROM members m JOIN "user" u ON u.id=m.user_id
    WHERE m.case_id=$1 AND (m.role<>'client' OR m.user_id=$2) ORDER BY m.user_id FOR SHARE OF m,u`,
    [data.caseId, client],
  )
  const devices = await q<{ id: string; user_id: string; public_key: string }>(
    `
    SELECT d.id,d.user_id,d.public_key FROM devices d WHERE d.user_id=ANY($1) AND ${trusted}
    ORDER BY d.id FOR SHARE`,
    [members.map((m) => m.user_id)],
  )
  const expected = new Set(devices.map((d) => d.id))
  if (!devices.some((d) => d.id === actor.deviceId && d.user_id === actor.id)) {
    throw new HttpError(403, "revoked")
  }
  if (
    (client && !members.some((m) => m.role === "client")) ||
    !members.some((m) => m.role === "lead") ||
    members.some((m) => !devices.some((d) => d.user_id === m.user_id)) ||
    expected.size !== data.deviceIds.length ||
    !data.deviceIds.every((id) => expected.delete(id))
  ) {
    throw new HttpError(409, "recipients_changed")
  }
  return devices.map((d) => d.public_key)
}

export async function save(actor: Actor, req: Request, sharing = false) {
  const config = getConfig()
  await limit(`materials:${actor.id}`, config.materialsPerWindow)
  const { data, bytes } = await payload(req)
  if (!sharing && (!data.nonce || data.id !== recordId(actor.id, "material", data.nonce)))
    throw new HttpError(400, "invalid_input")
  const { id, caseId, kind, clientId, cipher, deviceIds } = data
  const keys = await transaction((q) => audience(q, actor, data, sharing))
  await checkEncryption(data, bytes, keys)
  const key = bytes ? await upload(bytes) : null
  return transaction(async (q) => {
    await q("SELECT pg_advisory_xact_lock(hashtextextended($1, 352))", [caseId])
    const currentKeys = await audience(q, actor, data, sharing)
    if (keys.some((key, index) => key !== currentKeys[index])) {
      throw new HttpError(409, "recipients_changed")
    }
    if (bytes) {
      const [quota] = await q<{ exceeded: boolean }>(
        `SELECT
        coalesce(sum(object_bytes + shared_bytes - CASE WHEN $2 AND id=$3 THEN shared_bytes ELSE 0 END),0)
        + $4::bigint > $5::bigint AS exceeded FROM materials WHERE case_id=$1`,
        [caseId, sharing, id, bytes.byteLength, config.caseStorageBytes],
      )
      if (quota.exceeded) throw new HttpError(413, "storage_limit")
    }
    if (sharing) {
      const [updated] = await q(
        `UPDATE materials SET shared_cipher=$1,shared_device_ids=$2,shared_object_key=$3,shared_bytes=$8
        WHERE id=$4 AND case_id=$5 AND kind=$6 AND client_id IS NOT DISTINCT FROM $7
          AND (object_key IS NULL)=($3::text IS NULL) RETURNING id`,
        [cipher, deviceIds, key, id, caseId, kind, clientId, bytes?.byteLength ?? 0],
      )
      if (!updated) throw new HttpError(404, "not_found")
    } else {
      const [created] = await q(
        `INSERT INTO materials
        (id,case_id,author_id,client_id,kind,cipher,device_ids,object_key,object_bytes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING RETURNING id`,
        [id, caseId, actor.id, clientId, kind, cipher, deviceIds, key, bytes?.byteLength ?? 0],
      )
      if (!created) {
        const [same] = await q(
          `SELECT 1 FROM materials WHERE id=$1 AND case_id=$2 AND author_id=$3
          AND cipher=$4 AND kind=$5 AND client_id IS NOT DISTINCT FROM $6`,
          [id, caseId, actor.id, cipher, kind, clientId],
        )
        if (!same) throw new HttpError(409, "conflict")
        return { id }
      }
      if (kind !== "notes") {
        const path = kind === "chat" ? "/chats" : "/documents"
        const href = `${path}?${new URLSearchParams({ caseId, ...(clientId && { clientId }) })}`
        await q(
          `INSERT INTO notifications (user_id,case_id,kind,href)
          SELECT user_id,$1,'message',$4 FROM members
          WHERE case_id=$1 AND (role<>'client' OR user_id=$2) AND user_id<>$3`,
          [caseId, clientId, actor.id, href],
        )
      }
    }
    if (key) await q("DELETE FROM material_cleanup WHERE object_key=$1", [key])
    await q(
      `SELECT pg_notify('solomon',json_build_object('user',user_id,'topic','materials')::text)
      FROM members WHERE case_id=$1 AND (role<>'client' OR user_id=$2)`,
      [caseId, sharing ? null : clientId],
    )
    return { id }
  })
}

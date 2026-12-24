import { z } from "zod"
import { isNumber, numberKey } from "../../shared/case-number.ts"
import { recordId } from "../../shared/record-id.ts"
import type { Actor } from "../access.ts"
import { transaction } from "../db.ts"
import { HttpError } from "../errors.ts"
import { lockCase } from "./lock.ts"
import { checkParties } from "./parties.ts"

const registryKeys = ["court", "judge", "category", "stage", "proceeding"] as const
const text = z
  .string()
  .trim()
  .max(512)
  .refine((value) => !value.includes("\0"))
const fields = z
  .strictObject({
    court: text,
    judge: text,
    category: text,
    stage: text,
    proceeding: text,
    tags: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(80)
          .refine((value) => !value.includes("\0")),
      )
      .max(50),
    parties: z
      .string()
      .trim()
      .max(524288)
      .regex(/^-----BEGIN PGP MESSAGE-----\r?\n[\s\S]+\r?\n-----END PGP MESSAGE-----$/)
      .refine((value) => !value.includes("\0"))
      .nullable(),
    tracking: z.boolean(),
    manualFields: z.array(z.enum(registryKeys)).max(registryKeys.length),
  })
  .partial()
const create = fields.extend({
  id: z.uuid(),
  nonce: z.uuid(),
  number: z.string().trim().max(128).refine(isNumber),
})
const patch = fields.extend({
  partiesVersion: z.literal(2).optional(),
  action: z.enum(["archive", "unarchive", "trash", "restore"]).optional(),
  updatedAt: z.iso.datetime({ offset: true }).optional(),
})

export async function createCase(actor: Actor, data: unknown) {
  if (!actor.lawyer) throw new HttpError(403, "forbidden")
  const input = create.parse(data)
  if (input.id !== recordId(actor.id, "case", input.nonce)) throw new HttpError(400, "invalid_input")
  return transaction(async (q) => {
    const [row] = await q<{ id: string }>(
      `INSERT INTO cases (id,number,court,judge,category,stage,proceeding,tags,parties,tracking,manual_fields)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO NOTHING RETURNING id`,
      [
        input.id,
        input.number,
        input.court ?? "",
        input.judge ?? "",
        input.category ?? "",
        input.stage ?? "",
        input.proceeding ?? "",
        [...new Set(input.tags)],
        input.parties ?? null,
        input.tracking ?? true,
        [...new Set(input.manualFields)],
      ],
    )
    if (!row) throw new HttpError(409, "case_exists")
    await q("INSERT INTO members(case_id,user_id,role) VALUES ($1,$2,'lead')", [row.id, actor.id])
    if (input.parties) await checkParties(q, row.id, input.parties)
    return row
  })
}

export async function updateCase(actor: Actor, id: string, data: unknown) {
  const { action, updatedAt, partiesVersion, ...changes } = patch.parse(data)
  if (
    !partiesVersion &&
    (changes.parties !== undefined || changes.court !== undefined || changes.proceeding !== undefined)
  )
    throw new HttpError(409, "parties_version")
  if (Object.keys(changes).length ? !updatedAt : !action) throw new HttpError(400, "invalid_input")
  return transaction(async (q) => {
    await lockCase(q, actor, id, action ? "manage" : "edit", action === "restore")
    if (changes.parties) await checkParties(q, id, changes.parties)
    if (changes.court !== undefined || changes.proceeding !== undefined) {
      const [current] = await q<{ court: string; proceeding: string }>(
        "SELECT court,proceeding FROM cases WHERE id=$1",
        [id],
      )
      if (
        (changes.court !== undefined && numberKey(changes.court) !== numberKey(current.court)) ||
        (changes.proceeding !== undefined &&
          numberKey(changes.proceeding) !== numberKey(current.proceeding))
      )
        await q(
          "UPDATE registry_tracking SET chosen_court=NULL,chosen_proceeding=NULL WHERE case_id=$1",
          [id],
        )
    }
    const values: unknown[] = [id]
    const assignments = ["updated_at=clock_timestamp()"]
    const bind = (value: unknown) => `$${values.push(value)}`
    for (const field of [...registryKeys, "tracking", "parties"] as const) {
      if (changes[field] !== undefined) assignments.push(`${field}=${bind(changes[field])}`)
    }
    if (changes.tags) assignments.push(`tags=${bind([...new Set(changes.tags)])}`)
    if (changes.manualFields) {
      assignments.push(`manual_fields=${bind([...new Set(changes.manualFields)])}`)
    } else {
      const edited = registryKeys.filter((key) => changes[key] !== undefined)
      if (edited.length)
        assignments.push(
          `manual_fields=ARRAY(SELECT DISTINCT unnest(manual_fields || ${bind(edited)}::text[]))`,
        )
    }
    if (action) {
      assignments.push(
        {
          archive: "archived_at=coalesce(archived_at,clock_timestamp())",
          unarchive: "archived_at=NULL",
          trash: "deleted_at=clock_timestamp()",
          restore: "deleted_at=NULL",
        }[action],
      )
    }
    if (action === "trash") {
      await q("DELETE FROM case_invites WHERE case_id=$1", [id])
      await q(
        `WITH rejected AS (
           UPDATE case_requests SET status='rejected', updated_at=clock_timestamp()
           WHERE case_id=$1 AND status='pending' RETURNING user_id
         )
         INSERT INTO notifications(user_id,kind,href)
         SELECT user_id,'rejected','/cases' FROM rejected`,
        [id],
      )
    }
    const version = updatedAt ? ` AND updated_at=${bind(updatedAt)}::timestamptz` : ""
    const [saved] = await q(
      `UPDATE cases SET ${assignments.join(",")} WHERE id=$1${version} RETURNING id`,
      values,
    )
    if (!saved) throw new HttpError(409, "case_changed")
    return { id }
  })
}

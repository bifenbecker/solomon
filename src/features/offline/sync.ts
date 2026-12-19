import { TZDate } from "@date-fns/tz"
import { z } from "zod"
import type { CaseItem, Member } from "@/entities/case"
import type { Actor } from "@/shared/session"
import { api, post } from "@/shared/api"
import { clearOffline, type Appointment, type Dialog, type Pending, type Snapshot } from "./storage"

type CaseAccess = CaseItem & { joinedAt?: string }

export async function checkActor(actor: Actor) {
  const { actor: current } = await api<{ actor: Actor | null }>("/api/me")
  if (current?.id !== actor.id || current.deviceId !== actor.deviceId) {
    await clearOffline(actor.deviceId)
    throw new Error("expired")
  }
}

async function dialogs(actor: Actor, caseId: string, role: CaseItem["role"]): Promise<Dialog[]> {
  const { items } = await api<{ items: Member[] }>(`/api/cases/${caseId}/members`)
  const members = items.filter((item) => item.status === "active")
  const lawyers = members.filter((item) => item.role !== "client")
  if (
    !members.some((item) => item.userId === actor.id && item.role === role) ||
    !lawyers.length ||
    lawyers.some((item) => !item.fingerprints.length)
  )
    return []
  const fingerprints = lawyers.flatMap((item) => item.fingerprints)
  const result: Dialog[] = role === "client" ? [] : [{ fingerprints }]
  for (const member of members) {
    if (
      member.role !== "client" ||
      !member.fingerprints.length ||
      (role === "client" && member.userId !== actor.id)
    )
      continue
    result.push({
      clientId: member.userId,
      name: member.name,
      fingerprints: [...fingerprints, ...member.fingerprints],
    })
  }
  return result
}

export async function snapshot(actor: Actor, previous?: Snapshot, stale = false): Promise<Snapshot> {
  const checkedAt = Date.now()
  const from = TZDate.tz("Europe/Kyiv")
  from.setHours(0, 0, 0, 0)
  const to = new TZDate(from, "Europe/Kyiv")
  to.setDate(to.getDate() + 7)
  const range = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })
  const [cases, calendar] = await Promise.all([
    api<{ items: CaseAccess[] }>("/api/cases?limit=10&sort=updated"),
    api<{ items: Appointment[] }>(`/api/calendar?${range}`),
    checkActor(actor),
  ])
  const cards = cases.items
    .slice(0, 10)
    .map(async ({ id, number, court, stage, role, joinedAt, updatedAt, nextHearing, nextDeadline }) => {
      const old = previous?.cards.find(
        (card) =>
          card.id === id &&
          card.role === role &&
          (joinedAt
            ? card.joinedAt === joinedAt
            : !stale && !!updatedAt && card.updatedAt === updatedAt),
      )
      return {
        id,
        number,
        court,
        stage,
        role,
        joinedAt,
        updatedAt,
        nextHearing,
        nextDeadline,
        messages: old?.messages ?? [],
        dialogs: await dialogs(actor, id, role),
      }
    })
  const events = calendar.items.map(async ({ id, kind, caseNumber, startsAt, court, room, title }) => {
    let text = ""
    if (kind === "personal" && title) {
      const { open } = await import("@/shared/crypto")
      text = await open(title, `calendar:${id}`, actor.id).catch(() => "")
    }
    return { id, kind, caseNumber, startsAt, court, room, title: text }
  })
  const [recent, appointments] = await Promise.all([Promise.all(cards), Promise.all(events)])
  await checkActor(actor)
  return {
    userId: actor.id,
    deviceId: actor.deviceId,
    checkedAt,
    cards: recent,
    events: appointments,
    queue: previous?.queue ?? [],
  }
}

export type Approval = (number: string, fingerprints: string[]) => boolean

async function delivered(actor: Actor, pending: Pending, active: () => boolean) {
  const { id, caseId, clientId } = pending
  const params = new URLSearchParams({ id, caseId, kind: "chat" })
  if (clientId) params.set("clientId", clientId)
  type Item = {
    id: string
    authorId: string
    caseId: string
    clientId: string | null
    kind: string
    attachment: boolean
  }
  while (active()) {
    const page = await api<{ items: Item[]; next: string | null }>(`/api/materials?${params}`)
    if (
      page.items.some(
        (item) =>
          item.id === id &&
          item.authorId === actor.id &&
          item.caseId === caseId &&
          item.clientId === (clientId ?? null) &&
          item.kind === "chat" &&
          !item.attachment,
      )
    )
      return true
    if (!page.next) return false
    params.set("before", page.next)
  }
  throw new Error("locked")
}

export async function replay(
  actor: Actor,
  data: Snapshot,
  save: (snapshot: Snapshot) => Promise<void>,
  active: () => boolean,
  approve?: Approval,
) {
  let blocked = false
  let revoked = false
  for (const pending of data.queue) {
    if (!active()) throw new Error("locked")
    const { caseId, clientId, id } = pending
    try {
      const { recipients, reshare, seal } = await import("@/shared/crypto")
      const [current, group] = await Promise.all([
        api<CaseAccess>(`/api/cases/${caseId}`),
        recipients(caseId, clientId),
      ])
      await checkActor(actor)
      if (!active()) throw new Error("locked")
      if (pending.joinedAt && pending.joinedAt !== current.joinedAt) throw new Error("forbidden")
      const deviceIds = group.map((item) => item.id)
      if (
        !deviceIds.includes(actor.deviceId) ||
        (clientId && !group.some((item) => item.userId === clientId))
      ) {
        blocked = true
        continue
      }
      const fingerprints = group.map((item) => item.fingerprint)
      const recipientsChanged = pending.fingerprints
        ? !sameDevices(fingerprints, pending.fingerprints)
        : !sameDevices(deviceIds, pending.deviceIds)
      const changed = recipientsChanged || !pending.joinedAt
      if (changed && pending.cipher && (await delivered(actor, pending, active))) {
        data = { ...data, queue: data.queue.filter((item) => item.id !== id) }
        await save(data)
        continue
      }
      if (changed && (!active() || !approve?.(current.number, fingerprints))) {
        blocked = true
        continue
      }
      let payload = pending
      if (changed || pending.text !== undefined) {
        const context = JSON.stringify(["materials", caseId, clientId ?? null, "chat", id, "body"])
        const cipher =
          pending.text !== undefined
            ? await seal(JSON.stringify({ text: pending.text }), context, group)
            : recipientsChanged
              ? await reshare(pending.cipher, context, group, actor.id)
              : pending.cipher
        await checkActor(actor)
        payload = {
          id,
          kind: "chat",
          caseId,
          clientId,
          deviceIds,
          cipher,
          joinedAt: current.joinedAt,
          updatedAt: current.updatedAt,
        }
        data = { ...data, queue: data.queue.map((item) => (item.id === id ? payload : item)) }
        await save(data)
      }
      if (!active() || !payload.cipher) throw new Error("locked")
      await post("/api/materials", {
        id,
        kind: "chat",
        caseId,
        clientId,
        deviceIds,
        cipher: payload.cipher,
      })
    } catch (error) {
      if (!(error instanceof Error)) throw error
      if (error.message === "recipients_changed" || error.message === "missing_keys") {
        blocked = true
        continue
      }
      if (error.message === "revoked") await clearOffline(actor.deviceId)
      if (error.message === "not_found" || error.message === "forbidden") {
        await checkActor(actor)
        revoked = true
      } else if (error.message !== "conflict" || !(await delivered(actor, pending, active))) throw error
    }
    data = { ...data, queue: data.queue.filter((item) => item.id !== id) }
    await save(data)
  }
  return { blocked, revoked }
}

function sameDevices(a: string[], b: string[]) {
  const ids = new Set(b)
  return a.length === b.length && a.every((id) => ids.delete(id))
}

export type QueueEvent = {
  path: string
  payload: unknown
  caseId: string
  clientId?: string
  deviceIds: string[]
  saved?: Promise<void>
}

const pending = z.strictObject({
  id: z.uuid(),
  kind: z.literal("chat"),
  caseId: z.uuid(),
  clientId: z.string().min(1).max(128).optional(),
  deviceIds: z.array(z.string().min(1).max(128)).min(1).max(300),
})
const message = z.union([
  pending.extend({
    cipher: z
      .string()
      .max(512 * 1024)
      .startsWith("-----BEGIN PGP MESSAGE-----")
      .regex(/-----END PGP MESSAGE-----\s*$/),
  }),
  pending.extend({ text: z.string().trim().min(1).max(8000) }),
])

export function parsePending({ path, payload, caseId, clientId, deviceIds }: QueueEvent): Pending {
  const p = message.parse(payload)
  if (
    path !== "/api/materials" ||
    p.caseId !== caseId ||
    p.clientId !== clientId ||
    !sameDevices(deviceIds, p.deviceIds)
  ) {
    throw new Error("invalid")
  }
  return p
}

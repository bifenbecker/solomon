import type { CaseItem, Member } from "@/entities/case"
import type { Actor } from "@/shared/session"
import { api, post } from "@/shared/api"
import { recordId } from "@/shared/record-id"
import {
  clearOffline,
  invalidate,
  lawyerRole,
  type Appointment,
  type Dialog,
  type Pending,
  type Snapshot,
} from "./storage"

export async function checkActor(actor: Actor) {
  const { actor: current, status } = await api<{ actor: Actor | null; status: string }>("/api/me")
  if (status === "locked") throw new Error("locked")
  if (current?.id !== actor.id || current.deviceId !== actor.deviceId) {
    await clearOffline(actor.deviceId)
    throw new Error("expired")
  }
  if (actor.lawyer && !current.lawyer) {
    await invalidate(actor.deviceId)
    throw new Error("expired")
  }
}

function sameAccess(a: CaseItem["role"], b: CaseItem["role"]) {
  return (a === "client") === (b === "client")
}

function dialogs(actor: Actor, members: Member[], role: CaseItem["role"]): Dialog[] {
  const lawyers = members.filter((item) => item.role !== "client")
  if (!lawyers.length || lawyers.some((item) => !item.fingerprints.length)) return []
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
  const from = new Date()
  from.setHours(0, 0, 0, 0)
  const to = new Date(from)
  to.setDate(to.getDate() + 7)
  const range = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })
  const [cases, calendar] = await Promise.all([
    api<{ items: CaseItem[] }>("/api/cases?limit=10&sort=updated"),
    api<{ items: Appointment[] }>(`/api/calendar?${range}`),
    checkActor(actor),
  ])
  const pinned = previous?.cards.filter((card) => card.dialogs?.some((dialog) => dialog.draft)) ?? []
  const retained = await Promise.all(
    pinned.map(async (card) => {
      try {
        const item =
          cases.items.find((item) => item.id === card.id) ??
          (await api<CaseItem>(`/api/cases/${card.id}`))
        return card.joinedAt === item.joinedAt && sameAccess(card.role, item.role) ? item : null
      } catch (error) {
        if (error instanceof Error && ["not_found", "forbidden"].includes(error.message)) return null
        throw error
      }
    }),
  )
  const selected = retained.filter((item) => item !== null)
  const cards = [...selected, ...cases.items.filter((item) => !selected.includes(item))]
    .slice(0, 10)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(async (item) => {
      const { id, number, court, stage, role, joinedAt, updatedAt, nextHearing, nextDeadline } = item
      const old = previous?.cards.find(
        (card) =>
          card.id === id &&
          sameAccess(card.role, role) &&
          (joinedAt
            ? card.joinedAt === joinedAt
            : !stale && !!updatedAt && card.updatedAt === updatedAt),
      )
      const { items } = await api<{ items: Member[] }>(`/api/cases/${id}/members`)
      const members = items.filter((member) => member.status === "active")
      const self = members.find((member) => member.userId === actor.id)
      const available = self && sameAccess(self.role, role) ? dialogs(actor, members, role) : []
      let parties
      if (
        actor.lawyer &&
        lawyerRole(role) &&
        lawyerRole(self?.role) &&
        !item.deletedAt &&
        item.parties
      ) {
        const { open } = await import("@/shared/crypto")
        parties = await open(item.parties, `parties:${id}`).catch(() => undefined)
      }
      for (const dialog of available) {
        dialog.draft = old?.dialogs?.find((item) => item.clientId === dialog.clientId)?.draft
      }
      return {
        item: { ...item, parties: null },
        parties,
        id,
        number,
        court,
        stage,
        role,
        joinedAt,
        updatedAt,
        nextHearing,
        nextDeadline,
        legacyMessages:
          old?.legacyMessages || old?.messages.some((message) => message.clientId === undefined),
        messages:
          old?.messages.filter((message) =>
            available.some((dialog) => (dialog.clientId ?? null) === message.clientId),
          ) ?? [],
        dialogs: available,
      }
    })
  const events = calendar.items.map(
    async ({ id, caseId, kind, caseNumber, startsAt, court, room, title }) => {
      let text = ""
      if (kind === "personal" && title) {
        const { open } = await import("@/shared/crypto")
        text = await open(title, `calendar:${id}`, actor.id).catch(() => "")
      }
      return { id, caseId, kind, caseNumber, startsAt, court, room, title: text }
    },
  )
  const [recent, appointments] = await Promise.all([Promise.all(cards), Promise.all(events)])
  await checkActor(actor)
  return {
    userId: actor.id,
    lawyer: actor.lawyer,
    name: actor.name,
    deviceId: actor.deviceId,
    checkedAt,
    cards: recent,
    events: appointments,
    calendarRange: { from: from.getTime(), to: to.getTime() },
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
  if (!active()) throw new Error("locked")
  const { items } = await api<{ items: Item[] }>(`/api/materials?${params}`)
  return items.some(
    (item) =>
      item.id === id &&
      item.authorId === actor.id &&
      item.caseId === caseId &&
      item.clientId === (clientId ?? null) &&
      item.kind === "chat" &&
      !item.attachment,
  )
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
    let payload = pending
    try {
      const { recipients, reshare, seal, openQueued } = await import("@/shared/crypto")
      const [current, group] = await Promise.all([
        api<CaseItem>(`/api/cases/${caseId}`),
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
      if ((changed || !pending.nonce) && pending.cipher && (await delivered(actor, pending, active))) {
        data = { ...data, queue: data.queue.filter((item) => item.id !== id) }
        await save(data)
        continue
      }
      if (changed && (!active() || !approve?.(current.number, fingerprints))) {
        blocked = true
        continue
      }
      if (changed || !pending.nonce || pending.text !== undefined) {
        const nonce = pending.nonce ?? id
        const nextId = recordId(actor.id, "material", nonce)
        const context = (key: string) =>
          JSON.stringify(["materials", caseId, clientId ?? null, "chat", key, "body"])
        let cipher: string
        if (pending.text !== undefined) {
          cipher = await seal(JSON.stringify({ text: pending.text }), context(nextId), group)
        } else if (!pending.nonce) {
          const text = await openQueued(pending.cipher, context(id), actor.id)
          cipher = await seal(text, context(nextId), group)
        } else {
          cipher = await reshare(pending.cipher, context(id), group, actor.id)
        }
        await checkActor(actor)
        payload = {
          id: nextId,
          nonce,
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
        id: payload.id,
        nonce: payload.nonce,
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
      } else if (error.message !== "conflict" || !(await delivered(actor, payload, active))) throw error
    }
    data = { ...data, queue: data.queue.filter((item) => item.id !== payload.id) }
    await save(data)
  }
  return { blocked, revoked }
}

export function sameDevices(a: string[], b: string[]) {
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

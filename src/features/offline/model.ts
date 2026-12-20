import { useSyncExternalStore } from "react"
import type { Actor } from "@/shared/session"
import { clearOffline, invalidate, load, ttl, valid, type Snapshot, type Excerpt } from "./storage"
import { checkActor, replay, snapshot, type Approval, type QueueEvent } from "./sync"

type State = {
  status: "loading" | "unsupported" | "off" | "locked" | "ready" | "changed" | "failed"
  busy: boolean
  checkedAt: number
  count: number
}
type Session = {
  parsePending: typeof import("./pending").parsePending
  data: Snapshot
  save: (snapshot: Snapshot, active: () => boolean) => Promise<void>
  suspend: (active: () => boolean) => Promise<void>
  refreshPending?: boolean
  verify?: boolean
}

const initial: State = { status: "loading", busy: false, checkedAt: 0, count: 0 }
const listeners = new Set<() => void>()
let state = initial
let session: Session | undefined
let generation = 0
let timer: number | undefined
let serial = Promise.resolve()

function update(changes: Partial<State>) {
  state = { ...state, ...changes }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useOffline() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => initial,
  )
}

export function lock() {
  generation++
  session = undefined
  window.clearTimeout(timer)
  update({ ...initial, status: "locked" })
}

export async function inspect(actor: Actor) {
  const task = generation
  const row = await load()
  if (task !== generation || session) return
  if (row && actor.deviceId !== row.deviceId) {
    await checkActor(actor)
    if (task === generation) await clearOffline(row.deviceId)
    return
  }
  update({ status: row ? "locked" : "off" })
}

export function unsupported() {
  lock()
  update({ status: "unsupported" })
}

function active(current: Session) {
  return current === session && valid(current.data.checkedAt)
}

function enqueue(work: (current: Session) => Promise<void>) {
  const current = session
  if (!current || !active(current)) return Promise.reject(new Error("locked"))
  const task = serial.then(async () => {
    if (!active(current)) throw new Error("locked")
    await work(current)
  })
  serial = task.catch((error) => {
    if (error instanceof Error && error.message === "changed" && current === session) lock()
  })
  return task
}

async function save(current: Session, data: Snapshot) {
  if (!active(current)) throw new Error("locked")
  await current.save(data, () => active(current))
  if (current !== session) return
  current.data = data
  window.clearTimeout(timer)
  timer = window.setTimeout(lock, data.checkedAt + ttl - Date.now())
  update({ count: data.queue.length, checkedAt: data.checkedAt })
}

export async function unlock(actor: Actor) {
  if (state.busy || session) return
  const task = ++generation
  update({ busy: true })
  try {
    const [{ openVault }, row, { parsePending }] = await Promise.all([
      import("./vault"),
      load(),
      import("./pending"),
    ])
    if (task !== generation) return
    if (row && row.deviceId !== actor.deviceId) throw new Error("expired")
    if (!row && !navigator.onLine) throw new Error("offline")
    const vault = await openVault(row)
    if (task !== generation) return
    const old = vault.data
    if (old && (old.deviceId !== actor.deviceId || old.userId !== actor.id)) {
      await clearOffline(actor.deviceId)
      return
    }
    if (!navigator.onLine && (!old || row?.stale || !valid(old.checkedAt))) throw new Error("expired")
    const data = navigator.onLine || !old ? await snapshot(actor, old, row?.stale) : old
    if (task !== generation) return
    session = { data, save: vault.save, suspend: vault.suspend, parsePending }
    await save(session, data)
    if (task !== generation) return
    update({ status: "ready", busy: false })
  } catch (error) {
    if (task === generation) {
      session = undefined
      update({ busy: false })
      if (error instanceof Error && error.message === "unsupported") unsupported()
    }
    throw error
  }
  if (session.data.queue.length || session.refreshPending) {
    const { refreshPending, verify } = session
    session.refreshPending = false
    session.verify = false
    await refresh(actor, { replayOnly: !refreshPending, verify })
  }
}

export async function refresh(
  actor: Actor,
  options: { approve?: Approval; replayOnly?: boolean; verify?: boolean } = {},
) {
  const { approve, replayOnly, verify } = options
  if (!session || !navigator.onLine) {
    if (verify) await invalidate(actor.deviceId)
    return
  }
  if (session.data.userId !== actor.id || session.data.deviceId !== actor.deviceId) {
    lock()
    return
  }
  if (state.busy) {
    session.refreshPending = true
    session.verify ||= verify
    return
  }
  const task = generation
  let checked = false
  update({ busy: true })
  try {
    await enqueue(async (current) => {
      if (!replayOnly) {
        if (verify) await current.suspend(() => active(current))
        const data = await snapshot(actor, current.data)
        await save(current, data)
        checked = true
      }
      const result = await replay(
        actor,
        current.data,
        (data) => save(current, data),
        () => active(current),
        approve,
      )
      if (active(current)) update({ status: result.blocked ? "changed" : "ready" })
      if (result.revoked) throw new Error("dropped")
    })
  } catch (error) {
    if (verify && !checked) {
      if (task === generation) lock()
      await invalidate(actor.deviceId)
    }
    if (task === generation && !(error instanceof Error && error.message === "dropped")) {
      if (!approve && session.data.queue.length) lock()
      else update({ status: "failed" })
    }
    throw error
  } finally {
    if (task === generation) {
      update({ busy: false })
      if (session.refreshPending) {
        const verifyPending = session.verify
        session.refreshPending = false
        session.verify = false
        await refresh(actor, { verify: verifyPending })
      }
    }
  }
}

export function unlocked() {
  return !!session && active(session)
}

export function queue(detail: QueueEvent) {
  return enqueue(async (current) => {
    const pending = current.parsePending(detail)
    if (!pending.deviceIds.includes(current.data.deviceId)) throw new Error("invalid")
    const card = current.data.cards.find((card) => card.id === pending.caseId)
    pending.joinedAt = card?.joinedAt
    pending.updatedAt = card?.updatedAt
    if (current.data.queue.some((item) => item.id === pending.id)) return
    await save(current, { ...current.data, queue: [...current.data.queue, pending] })
  })
}

export function messages({ caseId, items }: { caseId: string; items: Excerpt[] }) {
  return enqueue(async (current) => {
    const card = current.data.cards.find((item) => item.id === caseId)
    if (!card) return
    const messages = items
      .filter((item) => !card.joinedAt || Date.parse(item.at) >= Date.parse(card.joinedAt))
      .map(({ text, author, at }) => ({ text, author, at }))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .slice(-20)
    if (JSON.stringify(card.messages) === JSON.stringify(messages)) return
    const cards = current.data.cards.map((item) => (item === card ? { ...card, messages } : item))
    await save(current, { ...current.data, cards })
  })
}

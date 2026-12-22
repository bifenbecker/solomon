import { z } from "@/shared/validation"
import { api, post } from "@/shared/api"
import { recordId } from "@/shared/record-id"
import type { Recipient } from "@/shared/crypto"

export type Mode = "chat" | "documents" | "notes"
export type Scope = { caseId: string; clientId?: string; kind: Mode }
export type Channels = {
  role: "lead" | "lawyer" | "client"
  clients: { id: string; name: string; active: boolean }[]
  maxFileBytes: number
}
type Material = {
  id: string
  seq: string
  kind: Mode
  caseId: string
  clientId: string | null
  authorId: string
  at: string
  cipher: string
  attachment: boolean
}
export type Item = Material & { author: string; status: null | 1 | 2 }
export type Page = { items: Item[]; next: string | null }
export type Pending = Material & { remaining: number }
const content = z.object({
  text: z.string().max(8000),
  file: z.object({ name: z.string().min(1).max(512), size: z.number().int().nonnegative() }).optional(),
})
export type Content = z.infer<typeof content>
export const base = "/api/materials"

export function accessLost(error: unknown) {
  return (
    error instanceof Error &&
    ["forbidden", "not_found", "revoked", "unauthorized", "device_required", "access_limit"].includes(
      error.message,
    )
  )
}

function context(item: Pick<Material, "id" | "caseId" | "kind" | "clientId">, part: "body" | "file") {
  return JSON.stringify(["materials", item.caseId, item.clientId, item.kind, item.id, part])
}

export async function decrypt(item: Item, scope: Scope) {
  if (
    item.caseId !== scope.caseId ||
    item.clientId !== (scope.clientId ?? null) ||
    (item.kind !== scope.kind &&
      !(scope.kind === "documents" && item.attachment && item.kind === "chat"))
  ) {
    throw new Error("invalid_scope")
  }
  const { open } = await import("@/shared/crypto")
  const data = content.parse(JSON.parse(await open(item.cipher, context(item, "body"), item.authorId)))
  if (!!data.file !== item.attachment) throw new Error("invalid_file")
  return data
}

async function encryptedFile(item: Material, signal?: AbortSignal) {
  const params = new URLSearchParams({ caseId: item.caseId, id: item.id })
  const response = await fetch(`${base}/file?${params}`, {
    headers: accessHeaders(),
    mode: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal,
  })
  if (response.status === 423) locked()
  if (!response.ok) throw new Error("unavailable")
  return new Uint8Array(await response.arrayBuffer())
}

export async function download(item: Item, file: NonNullable<Content["file"]>) {
  const { openFile } = await import("@/shared/crypto")
  const bytes = await openFile(await encryptedFile(item), context(item, "file"), item.authorId)
  if (bytes.length !== file.size) throw new Error("invalid_file")
  const blob = new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" })
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = file.name.replace(/[/\\\u202a-\u202e\u2066-\u2069]/g, "_")
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
}

function upload(path: string, payload: unknown, bytes?: Uint8Array, signal?: AbortSignal) {
  if (!bytes) return post(path, payload)
  const form = new FormData()
  form.append("payload", JSON.stringify(payload))
  form.append(
    "file",
    new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }),
    "encrypted.pgp",
  )
  return api(path, { method: "POST", body: form, signal })
}

export async function send(
  actorId: string,
  scope: Scope,
  text: string,
  file: File | null,
  recipients: Recipient[],
) {
  const nonce = crypto.randomUUID()
  const id = recordId(actorId, "material", nonce)
  const item = { ...scope, clientId: scope.clientId ?? null, id }
  const data = content.parse({ text, file: file ? { name: file.name, size: file.size } : undefined })
  const deviceIds = recipients.map((r) => r.id)
  let cipher: string | undefined
  if (navigator.onLine) {
    try {
      const { seal, sealFile } = await import("@/shared/crypto")
      cipher = await seal(JSON.stringify(data), context(item, "body"), recipients)
      const bytes = file
        ? await sealFile(new Uint8Array(await file.arrayBuffer()), context(item, "file"), recipients)
        : undefined
      await upload(base, { ...scope, id, nonce, cipher, deviceIds }, bytes)
      return "sent"
    } catch (error) {
      if (!(error instanceof TypeError)) throw error
    }
  }
  if (scope.kind !== "chat" || file) throw new Error("offline")
  const payload = { ...scope, id, nonce, deviceIds, ...(cipher ? { cipher } : { text: data.text }) }
  const detail = {
    path: base,
    payload,
    caseId: scope.caseId,
    clientId: scope.clientId,
    deviceIds,
    saved: undefined as Promise<void> | undefined,
  }
  window.dispatchEvent(new CustomEvent("solomon:queue", { detail, cancelable: true }))
  if (!detail.saved) throw new Error("queue_locked")
  await detail.saved
  return "queued"
}

export async function share(
  item: Pending,
  caseId: string,
  recipients: Recipient[],
  signal: AbortSignal,
) {
  if (caseId !== item.caseId) throw new Error("invalid_scope")
  const { reshare, reshareFile } = await import("@/shared/crypto")
  const cipher = await reshare(item.cipher, context(item, "body"), recipients, item.authorId)
  const bytes = item.attachment
    ? await reshareFile(
        await encryptedFile(item, signal),
        context(item, "file"),
        recipients,
        item.authorId,
      )
    : undefined
  signal.throwIfAborted()
  await upload(
    `${base}/history`,
    {
      id: item.id,
      caseId,
      kind: item.kind,
      clientId: item.clientId ?? undefined,
      cipher,
      deviceIds: recipients.map((r) => r.id),
    },
    bytes,
    signal,
  )
}
import { accessHeaders, locked } from "@/shared/access"

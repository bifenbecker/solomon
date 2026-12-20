import { z } from "@/shared/validation"
import type { Pending } from "./storage"
import { sameDevices, type QueueEvent } from "./sync"

const pending = z.strictObject({
  id: z.uuid(),
  nonce: z.uuid().optional(),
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

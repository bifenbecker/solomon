import { v5 } from "uuid"

export function recordId(actorId: string, kind: "case" | "event" | "material", nonce: string) {
  return v5(`${kind}:${nonce}`, actorId)
}

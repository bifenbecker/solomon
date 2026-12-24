import { z } from "zod"

const prefix = "solomon:parties:v1:"
const party = z.strictObject({
  type: z.enum(["person", "fop", "company", "other"]),
  name: z.string(),
  role: z.enum(["plaintiff", "defendant", "third", "other"]),
  customRole: z.string().optional(),
})
const data = z.strictObject({ legacy: z.string(), items: z.array(party).min(1) })

export type Party = z.infer<typeof party>
export type PartyData = z.infer<typeof data>

export function parseParties(text: string): PartyData {
  const fallback = { legacy: text, items: [] }
  if (!text.startsWith(prefix)) return fallback
  try {
    return data.parse(JSON.parse(text.slice(prefix.length)))
  } catch {
    return fallback
  }
}

export function serializeParties(data: PartyData): string {
  return data.items.length ? prefix + JSON.stringify(data) : data.legacy
}

export function partySummary(
  { legacy, items }: PartyData,
  t: (key: `partyRoles.${Party["role"]}`) => string,
): string {
  const lines = items.map(({ name, role, customRole }) => {
    const label = role === "other" && customRole ? customRole : t(`partyRoles.${role}`)
    return `${name} (${label})`
  })
  if (legacy) lines.push(legacy)
  return lines.join("\n")
}

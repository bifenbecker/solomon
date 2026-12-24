import { z } from "zod"
import { company, companyCode, type Company } from "./company.ts"

export const partiesLimit = 12_000
const prefix = "solomon:parties:v1:"
const registryPrefix = "solomon:parties:v2:"
const party = z
  .strictObject({
    type: z.enum(["person", "fop", "company", "other"]),
    name: z.string(),
    role: z.enum(["plaintiff", "defendant", "third", "other"]),
    customRole: z.string().optional(),
    dsa: z.literal(true).optional(),
    code: companyCode.optional(),
    company: company.optional(),
  })
  .refine(
    (item) =>
      (!item.code || item.type === "company") && (!item.company || item.company.code === item.code),
  )
const data = z
  .strictObject({
    legacy: z.string(),
    items: z.array(party),
    ignored: z.array(z.string()).optional(),
  })
  .refine(({ items, ignored }) => items.length || ignored?.length)

export type Party = z.infer<typeof party>
export type PartyData = z.infer<typeof data>

export function parseParties(text: string): PartyData {
  const fallback = { legacy: text, items: [] }
  if (!text.startsWith(prefix) && !text.startsWith(registryPrefix)) return fallback
  try {
    return data.parse(JSON.parse(text.slice(prefix.length)))
  } catch {
    return fallback
  }
}

export function serializeParties(data: PartyData): string {
  if (data.ignored?.length || data.items.some((item) => item.dsa))
    return registryPrefix + JSON.stringify(data)
  return data.items.length ? prefix + JSON.stringify(data) : data.legacy
}

export function companyCodes(items: Party[], requested?: string) {
  const codes = new Set<string>()
  for (const { code, company } of items) {
    if (!code) continue
    const fresh = company && Date.now() - Date.parse(company.checkedAt) < 86_400_000
    if (requested ? code === requested : !fresh) codes.add(code)
  }
  return codes
}

export function updateCompanies(data: PartyData, results: Map<string, Company>) {
  const items = data.items.map((party) => {
    const value = party.code && results.get(party.code)
    if (!value || value.code !== party.code) return party
    const previous = party.company
    if (previous && Date.parse(value.checkedAt) <= Date.parse(previous.checkedAt)) return party
    return { ...party, company: value }
  })
  return items.some((item, index) => item !== data.items[index])
    ? serializeParties({ ...data, items })
    : null
}

type RoleTranslator = (key: `partyRoles.${Party["role"]}`) => string

export function partyRoleLabel({ role, customRole }: Party, t: RoleTranslator) {
  return role === "other" && customRole ? customRole : t(`partyRoles.${role}`)
}

export function partySummary({ legacy, items }: PartyData, t: RoleTranslator): string {
  const lines = items.map(
    (party) => `${party.name}${party.code ? ` · ${party.code}` : ""} (${partyRoleLabel(party, t)})`,
  )
  if (legacy) lines.push(legacy)
  return lines.join("\n")
}

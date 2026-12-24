import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex } from "@noble/hashes/utils.js"
import { parseParties, partiesLimit, serializeParties, type Party, type PartyData } from "./parties.ts"

function key({ name, role, customRole }: Party) {
  const label = role === "other" ? customRole : role
  const value = `${name.trim()}\n${label ?? ""}`
    .normalize("NFC")
    .toLowerCase()
    .replace(/[ \t]+/g, " ")
  return bytesToHex(sha256(new TextEncoder().encode(value)).subarray(0, 16))
}

export function importParties(text: string, participants?: Party[]) {
  if (!Array.isArray(participants) || !participants.length) return text
  const data = parseParties(text)
  if (data.legacy.startsWith("solomon:parties:")) return text
  const seen = new Set(data.ignored)
  for (const item of data.items) seen.add(key(item))
  const count = data.items.length
  for (const party of participants) {
    const id = key(party)
    if (seen.has(id)) continue
    seen.add(id)
    data.items.push({ ...party, dsa: true })
  }
  if (data.items.length === count) return text
  const next = serializeParties(data)
  return next.length <= partiesLimit ? next : null
}

export function editParty(data: PartyData, index: number, party: Party | null) {
  const previous = data.items[index]
  const items = [...data.items]
  if (party) items[index] = party
  else items.splice(index, 1)
  const original = previous && key(previous)
  let ignored = data.ignored
  if (original && (!party || original !== key(party))) {
    if (!ignored?.includes(original)) ignored = [...(ignored ?? []), original]
  } else if (previous?.dsa && party) items[index] = { ...party, dsa: true }
  return serializeParties({ ...data, items, ignored })
}

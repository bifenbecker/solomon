import assert from "node:assert/strict"
import { test } from "node:test"
import { parseParties, partiesLimit, serializeParties, type Party } from "./parties.ts"
import { parseDsaParties } from "./dsa.ts"
import { editParty, importParties as merge } from "./party-import.ts"

const importParties = (text: string, raw: string) => merge(text, parseDsaParties(raw))

const source = "Позивач: ТОВ «Приклад», Відповідач: Петренко Іван Васильович"

test("adds only new roles and preserves manual entries, verified company codes and legacy text", () => {
  const manual: Party = { name: "ТОВ «ПРИКЛАД»", type: "company", role: "plaintiff", code: "00032106" }
  const before = serializeParties({ legacy: "Архів", items: [manual] })
  const next = importParties(before, `${source}, Третя особа: ТОВ «Приклад»`)!
  assert.ok(before.startsWith("solomon:parties:v1:"))
  assert.ok(next.startsWith("solomon:parties:v2:"))
  const { legacy, items } = parseParties(next)
  assert.equal(legacy, "Архів")
  assert.deepEqual(items[0], manual)
  assert.equal(items.length, 3)
  assert.deepEqual(items[2], { name: "ТОВ «Приклад»", type: "company", role: "third", dsa: true })
  assert.equal(importParties(next, source), next)
  const removed = editParty(parseParties(next), 0, null)
  assert.equal(importParties(removed, source), removed)
})

test("does not restore corrected or deleted participants, including the last one", () => {
  const original = parseParties(importParties("", source)!)
  const edited = editParty(original, 1, { name: "Петренко І.", type: "person", role: "third" })
  const removed = editParty(parseParties(edited), 0, null)
  assert.equal(importParties(removed, source.toLowerCase()), removed)
  assert.deepEqual(parseParties(removed).items, [{ name: "Петренко І.", type: "person", role: "third" }])
  const empty = editParty(parseParties(importParties("", "Заявник: А")!), 0, null)
  assert.equal(importParties(empty, "Заявник: А"), empty)
  assert.equal(parseParties(empty).items.length, 0)
  assert.equal(parseParties(importParties(empty, source)!).items.length, 2)
})

test("does not wrap unknown versions or truncate over-limit lists", () => {
  const unknown = "solomon:parties:v3:unknown"
  assert.equal(importParties(unknown, source), unknown)
  assert.equal(importParties("А".repeat(partiesLimit), source), null)
  assert.equal(importParties("Архів", ""), "Архів")
})

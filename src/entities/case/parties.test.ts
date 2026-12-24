import assert from "node:assert/strict"
import { test } from "node:test"
import { companyCodes, parseParties, serializeParties, updateCompanies, type Party } from "./parties.ts"

const code = "00032106"
const company = { code, name: "НБУ", checkedAt: "2026-01-01T00:00:00.000Z" }
const party: Party = { type: "company", role: "other", name: "Банк", customRole: "Кредитор", code }

test("refreshes each stale code once and keeps case-specific metadata", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(company.checkedAt) })
  const data = { legacy: "Архів", items: [party, { ...party, name: "Банк 2" }] }
  assert.deepEqual([...companyCodes(data.items)], [code])
  const next = parseParties(updateCompanies(data, new Map([[code, company]]))!)
  assert.equal(next.legacy, data.legacy)
  assert.deepEqual(
    next.items,
    data.items.map((item) => ({ ...item, company })),
  )
  t.mock.timers.tick(86_399_999)
  assert.equal(companyCodes(next.items).size, 0)
  assert.deepEqual([...companyCodes(next.items, code)], [code])
  t.mock.timers.tick(1)
  assert.deepEqual([...companyCodes(next.items)], [code])
  for (const result of [
    company,
    { ...company, checkedAt: "2025-01-01T00:00:00Z" },
    { ...company, code: "11111111" },
  ])
    assert.equal(updateCompanies(next, new Map([[code, result]])), null)
  assert.equal(updateCompanies(next, new Map()), null)
})

test("preserves old parties and never looks up inconsistent records", () => {
  assert.equal(serializeParties(parseParties("legacy")), "legacy")
  const old = { ...party }
  delete old.code
  const data = { legacy: "", items: [old] }
  assert.deepEqual(parseParties(serializeParties(data)), data)
  const invalid = serializeParties({ legacy: "", items: [{ ...party, code: "11111111", company }] })
  assert.deepEqual(parseParties(invalid), { legacy: invalid, items: [] })
})

import assert from "node:assert/strict"
import { test } from "node:test"
import { ZodError } from "zod"
import { lookupCompany } from "./companies.ts"

test("validates before fetching and coalesces public records for 24 hours", async (t) => {
  const code = "01234567"
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) })
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    const xml = `<export><company egrpou="${code}" name="\xd2\xce\xc2 &#039;A &amp; B&#039;"
      name_short="ABC" address=" Kyiv " director="D" director_gen="G" kved="" kved_number="11.22"
      inn="000123" inn_date="31.02.2026" last_update="31.12.2025" extra="ignored"/></export>`
    return new Response(Buffer.from(xml, "latin1"))
  })
  for (const raw of [{ code: "00000000" }, { code: 12345678 }, { code: "1234567&" }, { code, id: 1 }])
    await assert.rejects(lookupCompany(raw), ZodError)
  assert.equal(fetch.mock.callCount(), 0)
  const [first, second] = await Promise.all([lookupCompany({ code }), lookupCompany({ code })])
  assert.deepEqual(first, second)
  assert.deepEqual(JSON.parse(JSON.stringify(first)), {
    code,
    checkedAt: "2026-01-01T00:00:00.000Z",
    name: "ТОВ 'A & B'",
    shortName: "ABC",
    address: "Kyiv",
    director: "D",
    directorGen: "G",
    kvedNumber: "11.22",
    inn: "000123",
    sourceDate: "31.12.2025",
  })
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(url, `https://adm.tools/action/gov/api/?egrpou=${code}`)
  assert.equal(options?.redirect, "error")
  assert.ok(options?.signal)
  t.mock.timers.tick(86_399_999)
  assert.deepEqual(await lookupCompany({ code }), first)
  assert.equal(fetch.mock.callCount(), 1)
  t.mock.timers.tick(1)
  await lookupCompany({ code })
  assert.equal(fetch.mock.callCount(), 2)
})

test("bounds the queue for distinct uncached requests", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.UTC(2028, 0, 1) })
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("<error/>"))
  const calls = Array.from({ length: 5 }, (_, i) =>
    assert.rejects(lookupCompany({ code: `1000000${i}` }), { status: 404 }),
  )
  await assert.rejects(lookupCompany({ code: "11111111" }), { status: 429 })
  assert.equal(fetch.mock.callCount(), 1)
  t.mock.timers.tick(2000)
  await Promise.all(calls)
  assert.equal(fetch.mock.callCount(), 5)
})

test("backs off on misses and fails closed on upstream errors or unexpected XML", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2029, 0, 1) })
  const code = "99999999"
  const record = `<export><company egrpou="${code}" name="Test"/></export>`
  const responses = [
    new Response("<error>missing</error>"),
    new Response(record, { status: 503 }),
    new Response(record.replace(code, "12345678")),
    new Response(`<!DOCTYPE export>${record}`),
    new Response(record.replace("</export>", "<company/></export>")),
    new Response(record.slice(0, -1)),
    new Response(" ".repeat(16384) + record),
  ]
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    const response = responses.shift()
    if (!response) throw new DOMException("timeout", "TimeoutError")
    return response
  })
  const count = responses.length + 1
  for (let i = 0; i < count; i++) {
    const status = i === 0 ? 404 : 502
    await assert.rejects(lookupCompany({ code }), { status })
    t.mock.timers.tick((i === 0 ? 300_000 : 30_000) - 1)
    await assert.rejects(lookupCompany({ code }), { status })
    assert.equal(fetch.mock.callCount(), i + 1)
    t.mock.timers.tick(1)
  }
})

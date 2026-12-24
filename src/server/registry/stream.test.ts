import assert from "node:assert/strict"
import { after, mock, test, type TestContext } from "node:test"
import { crc32, deflateRawSync } from "node:zlib"
import { ingest } from "./stream.ts"

mock.property(process, "env", {
  ...process.env,
  NODE_ENV: "test",
  DSA_PARTICIPANTS_KEY: "",
  APP_ORIGIN: "https://example.test",
  DATABASE_URL: "postgres://localhost/test",
  S3_BUCKET: "test",
  S3_REGION: "test",
  S3_ENDPOINT: "https://example.test",
  S3_ACCESS_KEY_ID: "test",
  S3_SECRET_ACCESS_KEY: "test",
  VAPID_SUBJECT: "mailto:test@example.test",
  VAPID_PUBLIC_KEY: "x".repeat(64),
})
after(() => mock.restoreAll())

const header =
  '"court_name"\t"case_number"\t"case_proc"\t"registration_date"\t"judge"\t"judges"\t"participants"\t"stage_date"\t"stage_name"\t"cause_result"\t"cause_dep"\t"type"\t"description"\n'
const row = "Суд\t123/456/26\t1\t22.12.2026\tСуддя\t\t\t23.12.2026\tРозгляд\t\t\t\t\n"
const data = header + row.repeat(1000)

function part(index: number | string, content = data, date = "23.12.2026") {
  return { name: `${date}_${index}.csv`, content }
}

function zip(...files: ReturnType<typeof part>[]) {
  const entries: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const { name, content } of files) {
    const body = deflateRawSync(content)
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc32(content), 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(Buffer.byteLength(content), 22)
    local.writeUInt16LE(name.length, 26)
    local.write(name, 30)
    const central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50)
    central.writeUInt16LE(20, 4)
    local.copy(central, 6, 4, 30)
    central.writeUInt32LE(offset, 42)
    central.write(name, 46)
    entries.push(local, body)
    directory.push(central)
    offset += local.length + body.length
  }
  const footer = Buffer.alloc(22)
  footer.writeUInt32LE(0x06054b50)
  footer.writeUInt16LE(files.length, 8)
  footer.writeUInt16LE(files.length, 10)
  footer.writeUInt32LE(Buffer.concat(directory).length, 12)
  footer.writeUInt32LE(offset, 16)
  return Buffer.concat([...entries, ...directory, footer])
}

function run(t: TestContext, body: Buffer, size = body.length, name = "stages") {
  t.mock.method(globalThis, "fetch", async () => new Response(new Uint8Array(body)))
  return ingest(
    { name, dataset: "", url: "https://example.test", size, published: new Date(), version: "1" },
    async () => {},
    async () => {},
  )
}

test("allows a header-only part 31 even when ZIP order differs from numeric order", async (t) => {
  assert.equal(Buffer.byteLength(header), 165)
  const files = Array.from({ length: 31 }, (_, i) => part(i, header + row.repeat(33)))
  const result = await run(t, zip(part(31, header), ...files))
  assert.equal(result.rows, 1023)
  assert.equal(result.rejected, 0)
})

test("accepts stages without a trailing empty part", async (t) => {
  assert.equal((await run(t, zip(part(0)))).rows, 1000)
})

for (const [reason, files] of [
  ["empty_part", [part(0, header)]],
  ["empty_part", [part(0), part(2), part(1, header)]],
  ["missing_header", [part(0), part(1, "")]],
  ["part_gap", [part(0), part(2, header)]],
  ["duplicate_part", [part(0), part("00")]],
  ["part_date", [part(0), part(1, header, "24.12.2026")]],
  ["too_few_rows", [part(0, header + row), part(1, header)]],
  ["too_many_rejected", [part(0, data + "invalid\n".repeat(21)), part(1, header)]],
] as const) {
  test(`rejects ${reason} in ${files.length} stage parts`, async (t) => {
    await assert.rejects(run(t, zip(...files)), { message: "incomplete", reason })
  })
}

test("rejects a malformed final header", async (t) => {
  await assert.rejects(run(t, zip(part(0), part(1, header.replace("judge", "other")))), {
    message: "format",
  })
})

test("checks CRC even on a header-only final part", async (t) => {
  const body = zip(part(1, header), part(0))
  body[14] ^= 1
  await assert.rejects(run(t, body), { message: "incomplete", reason: "entry_crc" })
})

test("rejects a truncated download", async (t) => {
  const body = zip(part(0), part(1, header))
  await assert.rejects(run(t, body.subarray(0, -1), body.length), {
    message: "incomplete",
    reason: "download_size",
  })
})

test("rejects an inconsistent ZIP entry count", async (t) => {
  const body = zip(part(0), part(1, header))
  body.writeUInt16LE(1, body.length - 12)
  await assert.rejects(run(t, body), { message: "incomplete", reason: "zip_count" })
})

test("still rejects header-only hearings and documents", async (t) => {
  const hearings = "date\tjudges\tcase\tcourt_name\tcourt_room\tcase_involved\tcase_description\n"
  const content =
    "doc_id\tcourt_code\tjudgment_code\tjustice_kind\tcategory_code\tcause_num\tadjudication_date\treceipt_date\tjudge\tdoc_url\tstatus\tdate_publ\n"
  const failure = { message: "incomplete", reason: "empty_file" }
  await assert.rejects(run(t, Buffer.from(hearings), hearings.length, "hearings"), failure)
  const body = zip({ name: "documents.csv", content })
  await assert.rejects(run(t, body, body.length, "2026"), failure)
})

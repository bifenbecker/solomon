import assert from "node:assert/strict"
import { after, mock, test, type TestContext } from "node:test"
import { setImmediate } from "node:timers/promises"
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

function zip(...files: (ReturnType<typeof part> & { stored?: boolean })[]) {
  const entries: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const { name, content, stored } of files) {
    const body = stored ? Buffer.from(content) : deflateRawSync(content)
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(stored ? 0 : 8, 8)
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

function run(
  t: TestContext,
  body: Buffer | ReadableStream<Uint8Array>,
  size = body instanceof Buffer ? body.length : 0,
  name = "stages",
) {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(body instanceof ReadableStream ? body : new Uint8Array(body)),
  )
  return ingest(
    { name, dataset: "", url: "https://example.test", size, published: new Date(), version: "1" },
    async () => {},
    async () => {},
  )
}

const stored = zip(
  ...Array.from({ length: 32 }, (_, i) => ({
    ...part(i, i === 31 ? header : data),
    stored: true,
  })),
)

function chunks(body: Buffer, size: number) {
  let offset = 0
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      await setImmediate()
      if (offset >= body.length) return controller.close()
      controller.enqueue(body.subarray(offset, offset + size))
      offset += size
    },
  })
}

for (const size of [4093, 65536, 131072]) {
  test(`finishes 32 stored entries in ${size}-byte chunks`, { timeout: 30000 }, async (t) => {
    const result = await run(t, chunks(stored, size), stored.length)
    assert.equal(result.rows, 31000)
    assert.equal(result.rejected, 0)
  })
}

for (const length of [50000, stored.length - 1]) {
  test(
    `rejects a ZIP cut at ${length} bytes even when metadata matches`,
    { timeout: 10000 },
    async (t) => {
      await assert.rejects(run(t, chunks(stored.subarray(0, length), 65536), length), {
        message: "incomplete",
        reason: "zip_footer",
      })
    },
  )
}

test("a timeout cancels a stalled download and its unfinished entry", { timeout: 5000 }, async (t) => {
  const timeout = new AbortController()
  t.mock.method(AbortSignal, "timeout", () => timeout.signal)
  const cancel = t.mock.fn()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(stored.subarray(0, 50000))
    },
    cancel,
  })
  const pending = run(t, body, stored.length)
  await setImmediate()
  timeout.abort(new DOMException("Timed out", "TimeoutError"))
  await assert.rejects(pending, { name: "TimeoutError" })
  assert.equal(cancel.mock.callCount(), 1)
})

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

test("accepts a complete ZIP in 128-byte chunks", { timeout: 5000 }, async (t) => {
  const body = zip(part(0))
  assert.equal((await run(t, chunks(body, 128), body.length)).rows, 1000)
})

test("keeps the original error when a bad header cancels the download", async (t) => {
  const body = zip({ ...part(0, "bad\n" + data), stored: true })
  await assert.rejects(run(t, chunks(body, 128), body.length), { message: "format" })
})

for (const queued of [true, false]) {
  test(
    `rejects trailing chunks without waiting for drain (queued: ${queued})`,
    { timeout: 5000 },
    async (t) => {
      const body = Buffer.concat([zip(part(0)), Buffer.alloc(50000)])
      const stream = queued
        ? new ReadableStream<Uint8Array>({
            start(controller) {
              for (let i = 0; i < body.length; i += 128) controller.enqueue(body.subarray(i, i + 128))
              controller.close()
            },
          })
        : chunks(body, 128)
      await assert.rejects(run(t, stream, body.length), {
        message: "incomplete",
        reason: "zip_early_close",
      })
    },
  )
}

test("rejects an early footer followed by a second consistent-looking footer", async (t) => {
  const original = zip(part(0))
  const body = Buffer.concat([original, original.subarray(-22)])
  const length = original.readUInt32LE(original.length - 10)
  body.writeUInt32LE(length + 22, body.length - 10)
  await assert.rejects(run(t, body), { message: "incomplete", reason: "directory_header" })
})

test("rejects a shifted directory even when its size balances the offset", async (t) => {
  const body = zip(part(0))
  body.writeUInt32LE(body.readUInt32LE(body.length - 6) + 1, body.length - 6)
  body.writeUInt32LE(body.readUInt32LE(body.length - 10) - 1, body.length - 10)
  await assert.rejects(run(t, body), { message: "incomplete", reason: "zip_offset" })
})

test("matches central entries by name and local offset, not by directory order", async (t) => {
  const body = zip(part(0), part(1, header))
  const start = body.readUInt32LE(body.length - 6)
  const middle = start + body.readUInt32LE(body.length - 10) / 2
  const first = Buffer.from(body.subarray(start, middle))
  body.copy(body, start, middle, body.length - 22)
  first.copy(body, middle)
  assert.equal((await run(t, body)).rows, 1000)
})

test("rejects a directory referring to the same local entry twice", async (t) => {
  const body = zip(part(0), part(1, header))
  const start = body.readUInt32LE(body.length - 6)
  const middle = start + body.readUInt32LE(body.length - 10) / 2
  body.copy(body, middle, start, middle)
  await assert.rejects(run(t, body), { message: "incomplete", reason: "directory_entry" })
})

for (const [field, position, reason] of [
  ["disk entry count", -14, "zip_count"],
  ["disk number", -18, "zip_disk"],
  ["central CRC", 16, "directory_crc"],
  ["compressed size", 20, "directory_metadata"],
  ["uncompressed size", 24, "directory_metadata"],
  ["local header offset", 42, "directory_entry"],
  ["file name", 46, "directory_entry"],
] as const) {
  test(`rejects inconsistent ${field}`, async (t) => {
    const body = zip(part(0))
    const start = position < 0 ? body.length : body.readUInt32LE(body.length - 6)
    body[start + position] ^= 1
    await assert.rejects(run(t, body), { message: "incomplete", reason })
  })
}

test("still rejects header-only hearings and documents", async (t) => {
  const hearings = "date\tjudges\tcase\tcourt_name\tcourt_room\tcase_involved\tcase_description\n"
  const content =
    "doc_id\tcourt_code\tjudgment_code\tjustice_kind\tcategory_code\tcause_num\tadjudication_date\treceipt_date\tjudge\tdoc_url\tstatus\tdate_publ\n"
  const failure = { message: "incomplete", reason: "empty_file" }
  await assert.rejects(run(t, Buffer.from(hearings), hearings.length, "hearings"), failure)
  const body = zip({ name: "documents.csv", content })
  await assert.rejects(run(t, body, body.length, "2026"), failure)
})

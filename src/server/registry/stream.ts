import { once } from "node:events"
import { pipeline } from "node:stream/promises"
import { crc32 } from "node:zlib"
import { parse } from "csv-parse"
import unzipper, { type Entry } from "unzipper"
import { numberKey } from "./match.ts"
import { participantCipher } from "./participants.ts"
import { getConfig } from "../config.ts"
import { ImportFailure, request, type Source } from "./source.ts"

const headers = {
  hearings: "date judges case court_name court_room case_involved case_description",
  stages:
    "court_name case_number case_proc registration_date judge judges participants stage_date stage_name cause_result cause_dep type description",
  documents:
    "doc_id court_code judgment_code justice_kind category_code cause_num adjudication_date receipt_date judge doc_url status date_publ",
}
type Kind = keyof typeof headers
export type Tracked = { numbers: Map<string, string[]>; documents: Set<string> }
type Row = Record<string, string | string[] | null | boolean>
const skippedPageBytes = 8192
const skippedPageCount = 2048
const maxFiles = 128
const footerBytes = 22
const maxDirectoryBytes = maxFiles * (46 + 3 * 0xffff)
type LocalEntry = Entry["vars"] & { uncompressedSize: number; offset: number }

function checkDirectory(tail: Buffer, offset: number, size: number, files: Map<string, LocalEntry>) {
  const footer = tail.subarray(-footerBytes)
  if (footer.readUInt32LE(4) !== 0 || footer.readUInt16LE(20) !== 0)
    throw new ImportFailure("incomplete", "zip_disk")
  if (footer.readUInt16LE(8) !== files.size || footer.readUInt16LE(10) !== files.size)
    throw new ImportFailure("incomplete", "zip_count")
  if (footer.readUInt32LE(16) !== offset) throw new ImportFailure("incomplete", "zip_offset")
  const length = footer.readUInt32LE(12)
  if (length > maxDirectoryBytes || offset + length + footerBytes !== size)
    throw new ImportFailure("incomplete", "zip_size")
  let directory = tail.subarray(-footerBytes - length, -footerBytes)
  while (directory.length) {
    if (directory.length < 46 || directory.readUInt32LE(0) !== 0x02014b50)
      throw new ImportFailure("incomplete", "directory_header")
    const nameEnd = 46 + directory.readUInt16LE(28)
    const end = nameEnd + directory.readUInt16LE(30) + directory.readUInt16LE(32)
    if (end > directory.length) throw new ImportFailure("incomplete", "directory_length")
    const name = directory.toString("utf8", 46, nameEnd)
    const entry = files.get(name)
    if (!entry || entry.offset !== directory.readUInt32LE(42))
      throw new ImportFailure("incomplete", "directory_entry")
    if (entry.crc32 !== directory.readUInt32LE(16))
      throw new ImportFailure("incomplete", "directory_crc")
    if (
      directory.readUInt16LE(34) !== 0 ||
      entry.flags !== directory.readUInt16LE(8) ||
      entry.compressionMethod !== directory.readUInt16LE(10) ||
      entry.compressedSize !== directory.readUInt32LE(20) ||
      entry.uncompressedSize !== directory.readUInt32LE(24)
    )
      throw new ImportFailure("incomplete", "directory_metadata")
    files.delete(name)
    directory = directory.subarray(end)
  }
  if (files.size) throw new ImportFailure("incomplete", "directory_missing")
}

function clean(value: string) {
  return value.trim().replace(/\s+/gu, " ").normalize("NFC")
}

function day(value: string) {
  const date = value.slice(0, 10)
  if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(date)) return null
  const parsed = new Date(date)
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(date) ? date : null
}

function localDate(value: string) {
  const match = /^(\d\d)\.(\d\d)\.(\d{4})/.exec(value.trim())
  return match ? day(`${match[3]}-${match[2]}-${match[1]}`) : null
}

function extract(
  kind: Exclude<Kind, "documents">,
  c: string[],
  cipher: ReturnType<typeof participantCipher>,
): Row | null {
  const stage = kind === "stages"
  const number = clean(c[stage ? 1 : 2])
  const key = numberKey(number)
  const court = clean(c[stage ? 0 : 3])
  if (!/\d/.test(key) || number.length > 128 || !court || court.length > 300) return null
  if (stage) {
    const proceeding = clean(c[2])
    if (proceeding.length > 200) return null
    return {
      key,
      number,
      court,
      proceeding,
      participants: cipher?.seal(c[6], key, court, proceeding) ?? null,
      judge: (clean(c[4]) || clean(c[5])).slice(0, 500),
      category: clean(c[11]).slice(0, 300),
      stage: clean(c[8]).slice(0, 300),
      changed_on: localDate(c[7]),
    }
  }
  const date = localDate(c[0])
  const time = /^\d\d\.\d\d\.\d{4} ([01]\d|2[0-3]):[0-5]\d$/.exec(c[0].trim())
  if (!date || !time) return null
  return {
    key,
    number,
    court,
    starts_at: `${date} ${time[0].slice(-5)}`,
    participants: cipher?.seal(c[5], key, court) ?? null,
    judge: clean(c[1]).slice(0, 500),
    room: clean(c[4]).slice(0, 150),
  }
}

export async function ingest(
  source: Source,
  insert: (batch: string, withdrawals?: boolean) => Promise<void>,
  progress: (percent: number) => Promise<void>,
  tracked?: Tracked,
  replay = false,
) {
  const { registry } = getConfig()
  const cipher = participantCipher()
  const stop = new AbortController()
  const signal = AbortSignal.any([AbortSignal.timeout(registry.timeoutMs), stop.signal])
  const reader = await request(source.url, signal)
  const limit = registry.expandedBytes
  let downloaded = 0,
    expanded = 0,
    rows = 0,
    rejected = 0,
    lastUpdate = 0,
    lastPercent = -1
  const zip = source.name !== "hearings"
  const skipped: Uint8Array[] = []
  let needsReplay = false,
    documentChecksum = 0

  function decision(c: string[]): Row | null | undefined {
    if (!tracked) throw new ImportFailure("format")
    const document = c[0]
    if (!/^\d{1,20}$/.test(document)) return null
    const targets = tracked.numbers.get(numberKey(c[5]))
    const known = tracked.documents.has(document)
    const withdrawn = c[10] === "0"
    if (!withdrawn && c[10] !== "1") return targets || known ? null : undefined
    if (!known && !replay && !needsReplay) {
      const id = Number(document)
      const address = id >>> 3
      const page = Math.floor(address / skippedPageBytes) % skippedPageCount
      const byte = address % skippedPageBytes
      const mask = 1 << (id & 7)
      if (targets) {
        if ((skipped[page]?.[byte] ?? 0) & mask) needsReplay = true
      } else if (!withdrawn) {
        const bits = (skipped[page] ??= new Uint8Array(skippedPageBytes))
        bits[byte] |= mask
      }
    }
    if (!targets && !known && !withdrawn) return
    const published = c[11].trim()
    if (!/^[\dT:Z +./-]{0,40}$/.test(published)) return null
    if (!targets && !known) return { document, published }
    const decided_on = withdrawn || !targets ? null : day(c[6])
    if (targets && !withdrawn && !decided_on) return null
    if (targets && !known) {
      if (tracked.documents.size >= 1000000) throw new ImportFailure("limit")
      tracked.documents.add(document)
    }
    return { document, decided_on, withdrawn: withdrawn || !targets, published, targets: targets ?? [] }
  }
  async function* download() {
    try {
      for (;;) {
        const { value, done } = await reader.read()
        signal.throwIfAborted()
        if (done) break
        downloaded += value.byteLength
        if (downloaded > source.size) throw new ImportFailure("limit")
        const percent = Math.min(99, Math.floor((downloaded / source.size) * 100))
        const elapsed = Date.now() - lastUpdate
        if (elapsed >= 60000 || (elapsed >= 5000 && percent !== lastPercent)) {
          await progress(percent)
          lastUpdate = Date.now()
          lastPercent = percent
        }
        yield Buffer.from(value.buffer, value.byteOffset, value.byteLength)
      }
      if (downloaded !== source.size) throw new ImportFailure("incomplete", "download_size")
    } finally {
      await reader.cancel().catch(() => undefined)
    }
  }

  async function consume(stream: AsyncIterable<Buffer>, kind?: Kind, entry?: Entry) {
    let size = 0,
      checksum = 0
    async function* checked() {
      const decoder = new TextDecoder("utf-8", { fatal: true })
      for await (const chunk of stream) {
        size += chunk.length
        expanded += chunk.length
        if (expanded > limit) throw new ImportFailure("limit")
        if (entry) checksum = crc32(chunk, checksum)
        try {
          decoder.decode(chunk, { stream: true })
        } catch {
          throw new ImportFailure("format")
        }
        yield chunk
      }
      try {
        decoder.decode()
      } catch {
        throw new ImportFailure("format")
      }
      if (entry) {
        if (checksum !== entry.vars.crc32) throw new ImportFailure("incomplete", "entry_crc")
        if (size !== (entry.vars as Entry["vars"] & { uncompressedSize: number }).uncompressedSize)
          throw new ImportFailure("incomplete", "entry_size")
      }
      if (kind === "documents") documentChecksum = checksum
    }
    if (!kind) {
      for await (const chunk of checked()) if (chunk.length) signal.throwIfAborted()
      return 0
    }
    const header = headers[kind].split(" ")
    const parser = parse({
      delimiter: "\t",
      bom: true,
      skip_empty_lines: true,
      max_record_size: 262144,
      relax_column_count: true,
      relax_quotes: true,
    })
    let seen = false,
      count = 0,
      links = 0,
      batchLinks = 0
    const batch: Row[] = []
    const withdrawals: Row[] = []
    await pipeline(
      checked(),
      parser,
      async (records: AsyncIterable<string[]>) => {
        for await (const columns of records) {
          if (!seen) {
            if (columns.length !== header.length || !header.every((name, i) => columns[i] === name))
              throw new ImportFailure("format")
            seen = true
            continue
          }
          count++
          rows++
          if (rows > 25000000) throw new ImportFailure("limit")
          const row =
            columns.length !== header.length
              ? null
              : kind === "documents"
                ? decision(columns)
                : extract(kind, columns, cipher)
          if (row === undefined) continue
          if (row === null || columns.some((value) => value.includes("\0"))) {
            rejected++
            continue
          }
          if (kind === "documents" && !row.targets) {
            withdrawals.push(row)
            if (withdrawals.length >= 2000) {
              await insert(JSON.stringify(withdrawals), true)
              withdrawals.length = 0
            }
            continue
          }
          if (Array.isArray(row.targets)) {
            links += row.targets.length
            batchLinks += row.targets.length
            if (links > 500000) throw new ImportFailure("limit")
          }
          batch.push(row)
          if (batch.length >= 2000 || batchLinks >= 10000) {
            await insert(JSON.stringify(batch))
            batch.length = 0
            batchLinks = 0
          }
        }
        if (batch.length) await insert(JSON.stringify(batch))
        if (withdrawals.length) await insert(JSON.stringify(withdrawals), true)
      },
      { signal },
    )
    if (!seen) throw new ImportFailure("incomplete", "missing_header")
    if (!count && kind !== "stages") throw new ImportFailure("incomplete", "empty_file")
    return count
  }
  if (!zip) await consume(download(), "hearings")
  else {
    const files = new Map<string, LocalEntry>()
    const tail = Buffer.alloc(Math.min(source.size, maxDirectoryBytes + footerBytes))
    const tailStart = source.size - tail.length
    let offset = 0
    const parts = new Map<number, number>()
    let stageDate: string | undefined
    const archive = unzipper.Parse({ forceStream: true })
    let active: Entry | undefined
    const cancel = () => {
      active?.destroy()
      archive.destroy()
      void reader.cancel().catch(() => undefined)
    }
    archive.on("error", (error) => stop.abort(error))
    const checkEnd = () => {
      if (downloaded < source.size) stop.abort(new ImportFailure("incomplete", "zip_early_close"))
    }
    archive.once("end", checkEnd)
    archive.once("close", checkEnd)
    signal.throwIfAborted()
    signal.addEventListener("abort", cancel, { once: true })
    async function feed() {
      for await (const chunk of download()) {
        signal.throwIfAborted()
        if (!archive.writable) throw new ImportFailure("incomplete", "zip_early_close")
        if (downloaded > tailStart) {
          const start = downloaded - chunk.length - tailStart
          chunk.copy(tail, Math.max(0, start), Math.max(0, -start))
        }
        if (!archive.write(chunk) && downloaded < source.size) await once(archive, "drain", { signal })
      }
      if (tail.length < footerBytes || tail.readUInt32LE(tail.length - footerBytes) !== 0x06054b50)
        throw new ImportFailure("incomplete", "zip_footer")
      archive.end()
    }
    async function processEntries() {
      for await (const entry of archive as AsyncIterable<Entry>) {
        signal.throwIfAborted()
        active = entry
        if (
          (source.name !== "stages" && files.has(entry.path)) ||
          files.size >= maxFiles ||
          entry.type !== "File" ||
          entry.vars.flags & 9 ||
          ![0, 8].includes(entry.vars.compressionMethod)
        )
          throw new ImportFailure("format")
        const vars = entry.vars as Entry["vars"] & { uncompressedSize: number }
        files.set(entry.path, { ...vars, offset })
        offset += 30 + vars.fileNameLength + vars.extraFieldLength + vars.compressedSize
        if (source.name === "stages") {
          const match = /^(\d\d\.\d\d\.\d{4})_(\d+)\.csv$/.exec(entry.path)
          if (!match || !localDate(match[1])) throw new ImportFailure("format")
          stageDate ??= match[1]
          if (stageDate !== match[1]) throw new ImportFailure("incomplete", "part_date")
          const part = Number(match[2])
          if (parts.has(part)) throw new ImportFailure("incomplete", "duplicate_part")
          parts.set(part, await consume(entry, "stages", entry))
        } else {
          if (!/^[a-z_]+\.csv$/.test(entry.path)) throw new ImportFailure("format")
          await consume(entry, entry.path === "documents.csv" ? "documents" : undefined, entry)
        }
        active = undefined
      }
    }
    const tasks = [feed(), processEntries()]
    try {
      await Promise.all(tasks)
      signal.throwIfAborted()
    } catch (error) {
      stop.abort(error)
      await Promise.allSettled(tasks)
      throw signal.reason
    } finally {
      signal.removeEventListener("abort", cancel)
    }
    checkDirectory(tail, offset, source.size, files)
    if (source.name === "stages") {
      for (let i = 0; i < parts.size; i++) {
        if (!parts.has(i)) throw new ImportFailure("incomplete", "part_gap")
        if (!parts.get(i) && (i === 0 || i !== parts.size - 1))
          throw new ImportFailure("incomplete", "empty_part")
      }
    }
  }
  if (rows < 1000) throw new ImportFailure("incomplete", "too_few_rows")
  if (rejected > rows * 0.02) throw new ImportFailure("incomplete", "too_many_rejected")
  return { rows, rejected, needsReplay, documentChecksum }
}

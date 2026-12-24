import timers from "node:timers/promises"
import { SaxesParser } from "saxes"
import { z } from "zod"
import { company, companyCode, type Company } from "../entities/case/company.ts"
import { HttpError } from "./errors.ts"

const input = z.strictObject({ code: companyCode })
const cache = new Map<string, { expires: number; value: Company | 404 | 502 }>()
const pending = new Map<string, Promise<Company>>()
let nextRequest = 0

function date(value?: string) {
  if (!value || !/^\d{2}\.\d{2}\.\d{4}$/.test(value)) return
  if (z.iso.date().safeParse(value.split(".").reverse().join("-")).success) return value
}

function parse(xml: string, code: string) {
  const parser = new SaxesParser({ xmlns: false })
  let root = ""
  let fields: Record<string, string> | undefined
  function invalid(): never {
    throw new Error("invalid_export")
  }
  parser.on("doctype", invalid)
  parser.on("cdata", invalid)
  parser.on("text", (text) => {
    if (root !== "error" && text.trim()) invalid()
  })
  parser.on("opentag", ({ name, attributes }) => {
    if (!root && (name === "export" || name === "error")) root = name
    else if (root === "export" && name === "company" && !fields) fields = attributes
    else invalid()
  })
  parser.write(xml).close()
  if (root === "error") return 404
  if (!fields || fields.egrpou !== code) invalid()
  return company.parse({
    code,
    checkedAt: new Date().toISOString(),
    name: fields.name,
    shortName: fields.name_short?.trim() || undefined,
    address: fields.address?.trim() || undefined,
    director: fields.director?.trim() || undefined,
    directorGen: fields.director_gen?.trim() || undefined,
    kved: fields.kved?.trim() || undefined,
    kvedNumber: fields.kved_number?.trim() || undefined,
    inn: fields.inn?.trim() || undefined,
    innDate: date(fields.inn_date),
    sourceDate: date(fields.last_update),
  })
}

async function request(code: string, wait: number) {
  if (wait) await timers.setTimeout(wait)
  const response = await fetch(`https://adm.tools/action/gov/api/?egrpou=${code}`, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  })
  const reader = response.body?.getReader()
  if (!reader) return 502
  const bytes = new Uint8Array(16384)
  let size = 0
  try {
    if (response.status !== 200) return 502
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (size + value.length > bytes.length) return 502
      bytes.set(value, size)
      size += value.length
    }
  } finally {
    await reader.cancel()
  }
  return parse(new TextDecoder("windows-1251", { fatal: true }).decode(bytes.subarray(0, size)), code)
}

function result(value: Company | 404 | 502) {
  if (value === 404) throw new HttpError(404, "not_found")
  if (value === 502) throw new HttpError(502, "company_unavailable")
  return value
}

export async function lookupCompany(raw: unknown) {
  const { code } = input.parse(raw)
  const now = Date.now()
  const cached = cache.get(code)
  if (cached && cached.expires > now) return result(cached.value)
  const existing = pending.get(code)
  if (existing) return existing
  const wait = Math.max(0, nextRequest - now)
  if (wait > 2000 || pending.size >= 15) throw new HttpError(429, "rate_limit")
  nextRequest = now + wait + 500
  const lookup = request(code, wait)
    .catch(() => 502 as const)
    .then((value) => {
      const ttl = value === 502 ? 30_000 : value === 404 ? 300_000 : 86_400_000
      cache.delete(code)
      if (cache.size >= 1000) cache.delete(cache.keys().next().value!)
      cache.set(code, { expires: Date.now() + ttl, value })
      return result(value)
    })
    .finally(() => pending.delete(code))
  pending.set(code, lookup)
  return lookup
}

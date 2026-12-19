import { z } from "zod"

export const registryConfig = z
  .object({
    REGISTRY_INTERVAL_MINUTES: z.coerce.number().int().min(15).max(1440).default(360),
    REGISTRY_COOLDOWN_MINUTES: z.coerce.number().int().min(5).max(1440).default(15),
    REGISTRY_DOWNLOAD_MB: z.coerce.number().int().min(1).max(4095).default(2048),
    REGISTRY_EXPANDED_MB: z.coerce.number().int().min(1).max(8192).default(8192),
    REGISTRY_TIMEOUT_MINUTES: z.coerce.number().int().min(5).max(180).default(90),
  })
  .parse(process.env)

const agency = "b5ee25dd-1516-4a2a-a9cb-7afb5e8ec61a"
export const datasets = {
  hearings: "42eaff6e-45da-4426-b4a1-f30989bfd36f",
  stages: "7e659fca-90c7-4002-bd96-00f9dbbbd251",
}
const resource = z.object({
  url: z
    .string()
    .regex(
      /^https:\/\/data\.gov\.ua\/dataset\/[0-9a-f-]{36}\/resource\/[0-9a-f-]{36}\/download\/[a-zA-Z0-9._-]+\.(zip|csv)$/i,
    ),
  size: z
    .number()
    .int()
    .positive()
    .max(registryConfig.REGISTRY_DOWNLOAD_MB * 1048576),
  last_modified: z.iso.datetime({ local: true }),
})
const dataset = z.object({
  id: z.uuid(),
  title: z.string(),
  organization: z.object({ id: z.string() }),
  resources: z.array(z.object({ url: z.string() }).passthrough()),
})
export class ImportFailure extends Error {}

export type Source = {
  name: string
  dataset: string
  url: string
  size: number
  published: Date
  version: string
}

export async function request(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    redirect: "error",
    cache: "no-store",
    signal,
    headers: { "User-Agent": "curl/8.14.1", "Accept-Encoding": "identity" },
  })
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel()
    throw new ImportFailure("network")
  }
  return response.body.getReader()
}

async function metadata(path: string) {
  const reader = await request(`https://data.gov.ua/api/3/action/${path}`, AbortSignal.timeout(60000))
  const chunks: Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > 4 * 1048576) {
      await reader.cancel()
      throw new ImportFailure("limit")
    }
    chunks.push(value)
  }
  return z
    .object({ success: z.literal(true), result: z.unknown() })
    .parse(JSON.parse(Buffer.concat(chunks).toString())).result
}

function source(name: string, data: z.infer<typeof dataset>, pattern: RegExp): Source {
  if (data.organization.id !== agency) throw new ImportFailure("metadata")
  const items = data.resources.filter((entry) => pattern.test(entry.url))
  if (items.length !== 1) throw new ImportFailure("metadata")
  const { url, size, last_modified } = resource.parse(items[0])
  if (!url.startsWith(`https://data.gov.ua/dataset/${data.id}/`)) throw new ImportFailure("metadata")
  const published = new Date(last_modified.endsWith("Z") ? last_modified : `${last_modified}Z`)
  return { name, dataset: data.id, url, size, published, version: `${last_modified}/${size}/${url}` }
}

export async function dsa(name: keyof typeof datasets) {
  const data = dataset.parse(await metadata(`package_show?id=${datasets[name]}`))
  return source(name, data, name === "hearings" ? /\.csv$/i : /\.zip$/i)
}

export async function decisions(year: number) {
  const q = encodeURIComponent(`Єдиний державний реєстр судових рішень за ${year} рік`)
  const found = z
    .object({ results: z.array(z.unknown()) })
    .parse(await metadata(`package_search?q=${q}&rows=100`))
  for (const entry of found.results) {
    const data = dataset.safeParse(entry)
    if (
      data.success &&
      data.data.organization.id === agency &&
      data.data.title.replace(/\.$/, "") === `Єдиний державний реєстр судових рішень за ${year} рік`
    ) {
      return source(String(year), data.data, new RegExp(`/edrsr_data_${year}\\.zip$`, "i"))
    }
  }
  throw new ImportFailure("metadata")
}

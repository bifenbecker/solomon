import type { Party } from "./parties.ts"

const roles = new Map<string, Party["role"]>([
  ["позивач", "plaintiff"],
  ["відповідач", "defendant"],
  ["третя особа", "third"],
])

function partyType(name: string): Party["type"] {
  if (/^(?:ФОП|фізична особа\s*[-–—]\s*підприємець)(?: |$)/iu.test(name)) return "fop"
  if (
    /^(?:ТОВ|ТДВ|АТ|ПАТ|ПрАТ|ПП|ДП|КП|ГО|ОСББ|товариство з (?:обмеженою|додатковою) відповідальністю|(?:(?:приватне|публічне) )?акціонерне товариство|(?:приватне|державне|комунальне) підприємство)(?= |["«“])/iu.test(
      name,
    )
  )
    return "company"
  if (/^(?:\p{Lu}[\p{Ll}'’ʼ-]+ ){2}\p{Lu}[\p{Ll}'’ʼ-]+(?:ич|івна|ївна|овна)$/u.test(name))
    return "person"
  return "other"
}

export function parseDsaParties(text: string): Party[] {
  const parties: Party[] = []
  const seen = new Set<string>()
  const clean = text.normalize("NFC").replace(/\s+/gu, " ").trim()
  const boundary =
    /, *(?!(?:яка|який|які|стосовно) )(?=[^ ,:;][^,:;]*(?:, (?:яка|який|які|стосовно) [^,:;]+)?:)/iu
  for (const entry of clean.split(boundary)) {
    const match =
      /^([\p{L}][\p{L} '’ʼ().–—-]*(?:, (?:яка|який|які|стосовно) [\p{L} .’ʼ'-]+)?): *([^:;|]+)$/u.exec(
        entry,
      )
    if (!match) continue
    const label = match[1].trim()
    const name = match[2].trim()
    if (label.length > 60 || name.length > 160 || !/\p{L}/u.test(name)) continue
    if (name.replace(/«[^»]*»|"[^"]*"/gu, "").includes(",")) continue
    if (
      /(?:ОСОБА|ІНФОРМАЦІЯ|НАЗВА|АДРЕСА|НОМЕР)[ _-]*\d+|\*{2,}|^(?:null|невідомо|не вказано|приховано|знеособлено)$/iu.test(
        name,
      )
    )
      continue
    const key = `${label}:${name}`.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const role = roles.get(label.toLowerCase()) ?? "other"
    parties.push({ name, type: partyType(name), role, ...(role === "other" && { customRole: label }) })
  }
  return parties
}

export function validCode(token: string) {
  return (
    token.length <= 128 && /^(?:[A-HJ-NP-Z2-9]{10}|[0-9A-F]{32})$/i.test(token.replace(/[\s-]/g, ""))
  )
}

export function parseCode(value: string, scanned = false) {
  const raw = value.trim()
  const prefix = `${location.origin}/invite#`
  const token = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  if ((scanned && token === raw) || !validCode(token)) return ""
  return token
}

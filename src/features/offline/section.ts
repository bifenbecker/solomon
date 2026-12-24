export function offlineSection(url: URL) {
  const path = url.pathname.split("/")[1]
  const hash = url.hash.slice(1)
  if (["today", "cases", "counterparties", "chats", "calendar"].includes(hash)) return hash
  if (path === "cases" && url.searchParams.get("tab") === "chat") return "chats"
  if (path === "offline") return hash || "today"
  return path || "today"
}

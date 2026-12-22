import { EventSource } from "eventsource"

export function installed() {
  return (
    matchMedia(
      "(display-mode: standalone), (display-mode: fullscreen), (display-mode: window-controls-overlay)",
    ).matches ||
    ("standalone" in navigator && navigator.standalone === true)
  )
}

let access: string | undefined
const handoff = "solomon-navigation"

export function resetLaunch() {
  access = crypto.randomUUID()
  sessionStorage.removeItem(handoff)
}

function context() {
  if (access) return access
  if (installed()) {
    const saved = sessionStorage.getItem(handoff)
    sessionStorage.removeItem(handoff)
    if (saved) {
      const { path, id, until } = JSON.parse(saved)
      const navigation = performance.getEntriesByType("navigation")[0] as
        | PerformanceNavigationTiming
        | undefined
      if (navigation?.type === "navigate" && path === location.pathname && until > Date.now())
        return (access = id as string)
    }
    return (access = crypto.randomUUID())
  }
  const key = "solomon-browser"
  const id = localStorage.getItem(key) || crypto.randomUUID()
  localStorage.setItem(key, id)
  return (access = id)
}

export function continueTo(path: string) {
  if (installed())
    sessionStorage.setItem(
      handoff,
      JSON.stringify({
        path: new URL(path, location.origin).pathname,
        id: context(),
        until: Date.now() + 10000,
      }),
    )
}

export function navigate(event: MouseEvent) {
  if (
    event.defaultPrevented ||
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return
  const link = event.target instanceof Element && event.target.closest("a")
  if (link && !link.target && link.origin === location.origin && !link.hasAttribute("download"))
    continueTo(link.pathname)
}

export function accessHeaders(init?: HeadersInit) {
  const headers = new Headers(init)
  headers.set("X-Solomon-Access", context())
  headers.set("X-Solomon-Mode", installed() ? "pwa" : "browser")
  return headers
}

export function locked() {
  window.dispatchEvent(new Event("solomon:locked"))
}

export function events() {
  const source = new EventSource(new URL("/api/events", location.origin), {
    fetch: async (url, init) => {
      const response = await fetch(url, {
        ...init,
        mode: "same-origin",
        redirect: "error",
        headers: accessHeaders(init?.headers),
      })
      if (response.status === 423) locked()
      return response
    },
  })
  source.addEventListener("locked", locked)
  return source
}

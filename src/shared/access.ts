import { EventSource } from "eventsource"

let launchPwa: boolean | undefined

export function installed() {
  return (launchPwa ??=
    matchMedia(
      "(display-mode: standalone), (display-mode: fullscreen), (display-mode: window-controls-overlay)",
    ).matches ||
    ("standalone" in navigator && navigator.standalone === true))
}

let access: string | undefined
const handoff = "solomon-navigation"
const reload = "solomon-reload"

export function protectPreview() {
  if (!installed()) return
  const blur = () => document.documentElement.setAttribute("data-preview", "")
  const focus = () => document.documentElement.removeAttribute("data-preview")
  if (!document.hasFocus()) blur()
  window.addEventListener("blur", blur)
  window.addEventListener("focus", focus)
  return () => {
    window.removeEventListener("blur", blur)
    window.removeEventListener("focus", focus)
    focus()
  }
}

export function resetLaunch() {
  access = crypto.randomUUID()
  sessionStorage.removeItem(handoff)
  sessionStorage.removeItem(reload)
}

function context() {
  if (access) return access
  if (installed()) {
    const navigation = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined
    const historyTraversal = navigation?.type === "back_forward"
    const saved = sessionStorage.getItem(
      navigation?.type === "reload" || historyTraversal ? reload : handoff,
    )
    sessionStorage.removeItem(handoff)
    sessionStorage.removeItem(reload)
    if (saved) {
      const { path, id, savedAt } = JSON.parse(saved)
      if (
        savedAt + 10000 > Date.now() &&
        ((historyTraversal && Math.floor(performance.timeOrigin) <= savedAt) ||
          ((navigation?.type === "navigate" || navigation?.type === "reload") &&
            path === location.pathname))
      )
        return (access = id as string)
    }
    return (access = crypto.randomUUID())
  }
  const key = "solomon-browser"
  const id = localStorage.getItem(key) || crypto.randomUUID()
  localStorage.setItem(key, id)
  return (access = id)
}

function saveAccess(path: string, key: string) {
  if (installed())
    sessionStorage.setItem(
      key,
      JSON.stringify({
        path: new URL(path, location.origin).pathname,
        id: context(),
        savedAt: Date.now(),
      }),
    )
}

export function continueTo(path: string) {
  saveAccess(path, handoff)
}

export function prepareReload() {
  saveAccess(location.pathname, reload)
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

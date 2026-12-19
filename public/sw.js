const shell = "solomon-shell-v1"
const offline = "/offline"
let preparing

async function prepare() {
  const options = { credentials: "omit", cache: "no-store", redirect: "error" }
  const page = await fetch(offline, options)
  if (!page.ok || !page.headers.get("content-type")?.includes("text/html")) throw new Error()
  const html = await page.text()
  if (!html.includes('id="solomon-offline"')) throw new Error()
  const files = new Set(["/icon-192.png", "/icon-512.png", "/mark.svg"])
  for (const [file] of html.matchAll(
    /(?:\/_next\/)?static\/(?:chunks|css|media)\/[\w./%~@()+[\],!-]+\.(?:js|css|woff2)(?:\?[\w=.&-]+)?/g,
  )) {
    const url = new URL(file.replaceAll("&amp;", "&"), `${self.location.origin}/_next/`)
    if (url.pathname.startsWith("/_next/static/")) files.add(url.href)
  }
  if (files.size <= 3) throw new Error()
  const cache = await caches.open(shell)
  await Promise.all(
    [...files].map(async (file) => {
      const stored = await cache.match(file)
      if (stored?.headers.get("cache-control")?.includes("immutable")) return
      const response = await fetch(file, options)
      if (
        !response.ok ||
        response.headers.get("content-type")?.includes("text/html") ||
        response.headers.get("cache-control")?.includes("private")
      )
        throw new Error()
      await cache.put(file, response)
    }),
  )
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
  })
  for (const name of [
    "content-security-policy",
    "permissions-policy",
    "referrer-policy",
    "x-frame-options",
    "x-content-type-options",
    "x-robots-tag",
  ]) {
    const value = page.headers.get(name)
    if (value) headers.set(name, value)
  }
  await cache.put(offline, new Response(html, { headers }))
  for (const request of await cache.keys()) {
    const url = new URL(request.url)
    if (url.pathname.startsWith("/_next/static/") && !files.has(url.href)) await cache.delete(request)
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener("message", (event) => {
  if (event.data !== "prepare-offline") return
  preparing ??= prepare().finally(() => {
    preparing = undefined
  })
  event.waitUntil(
    preparing.then(
      () => event.ports[0]?.postMessage(true),
      () => event.ports[0]?.postMessage(false),
    ),
  )
})

self.addEventListener("fetch", (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return
  if (
    url.pathname.startsWith("/_next/static/") ||
    /^\/icon-(192|512)\.png$/.test(url.pathname) ||
    url.pathname === "/mark.svg"
  ) {
    event.respondWith(
      caches.match(request, { cacheName: shell }).then((hit) => {
        if (!hit) return fetch(request)
        if (hit.headers.get("cache-control")?.includes("immutable")) return hit
        return fetch(request).catch(() => hit)
      }),
    )
  } else if (request.mode === "navigate" && !/^\/(?:api|_next)(?:\/|$)/.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const response = await fetch(request).catch(() => null)
        if (response && response.status < 500) return response
        return (await caches.match(offline, { cacheName: shell })) || response || Response.error()
      })(),
    )
  }
})

self.addEventListener("push", (event) => {
  const { title, body, url } = event.data?.json() ?? {}
  if (title !== "Solomon" || url !== "/notifications") return
  event.waitUntil(
    self.registration.showNotification(title, {
      body: body === "Новое уведомление" ? body : "Нове сповіщення",
      icon: "/icon-192.png",
      data: { url },
    }),
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow(event.notification.data.url))
})

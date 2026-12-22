const shell = "solomon-shell-v2"
const offline = "/offline"
let preparing

async function prepare(signal) {
  const options = {
    signal,
    mode: "same-origin",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  }
  const page = await fetch(offline, options)
  if (!page.ok || !page.headers.get("content-type")?.includes("text/html")) throw new Error()
  const html = await page.text()
  if (!html.includes('id="solomon-offline"')) throw new Error()
  const files = new Set()
  for (const [file] of html.matchAll(
    /(?:\/_next\/)?static\/(?:chunks|css|media)\/[\w./%~@()+[\],!-]+\.(?:js|css|woff2)(?:\?[\w=.&-]+)?/g,
  )) {
    const url = new URL(file.replaceAll("&amp;", "&"), `${self.location.origin}/_next/`)
    if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/"))
      files.add(url.href)
  }
  if (!files.size) throw new Error()
  const cache = await caches.open(shell)
  async function store(file) {
    const stored = await cache.match(file)
    if (stored?.headers.get("cache-control")?.includes("immutable")) return
    const response = await fetch(file, { ...options, cache: "default" })
    if (
      !response.ok ||
      response.headers.get("content-type")?.includes("text/html") ||
      response.headers.get("cache-control")?.includes("private")
    )
      throw new Error()
    await cache.put(file, response)
  }
  await Promise.all([...files].map(store))
  const optional = new Set(["/icon-192.png", "/icon-512.png", "/mark.svg", "/manifest.webmanifest"])
  for (const file of files) {
    if (!file.includes(".css")) continue
    const css = await (await cache.match(file)).text()
    for (const [, path] of css.matchAll(/url\(["']?([^"')\s]+\.woff2)/g)) {
      const url = new URL(path, file)
      if (url.origin !== self.location.origin || !url.pathname.startsWith("/_next/static/media/"))
        continue
      if (/-(cyrillic|latin)-wght-/.test(path)) optional.add(url.href)
    }
  }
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
  await Promise.allSettled([...optional].map(store))
  for (const request of await cache.keys()) {
    const url = new URL(request.url)
    if (url.pathname.startsWith("/_next/static/") && !files.has(url.href) && !optional.has(url.href))
      await cache.delete(request)
  }
}

function prepareShell() {
  if (preparing) return preparing
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 12000)
  preparing = prepare(controller.signal).finally(() => {
    clearTimeout(timeout)
    preparing = undefined
  })
  return preparing
}

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()))

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.delete("solomon-shell-v1"),
      prepareShell().catch(() => {}),
    ]),
  )
})

self.addEventListener("message", (event) => {
  if (event.data !== "prepare-offline") return
  event.waitUntil(
    prepareShell().then(
      () => event.ports[0]?.postMessage(true),
      () => event.ports[0]?.postMessage(false),
    ),
  )
})

async function navigate(request) {
  if (self.navigator.onLine !== false) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 8000)
    const response = await fetch(request, { signal: controller.signal }).catch(() => null)
    clearTimeout(timeout)
    if (response && response.status < 500) return response
  }
  const saved = await caches.match(offline, { cacheName: shell }).catch(() => null)
  if (saved) return saved
  const ru = self.navigator.language?.startsWith("ru")
  const text = ru
    ? "Офлайн-экран ещё не сохранён. Подключитесь к интернету и откройте кабинет."
    : "Офлайн-екран ще не збережено. Підключіться до інтернету й відкрийте кабінет."
  return new Response(
    `<!doctype html><html lang="${ru ? "ru" : "uk"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Solomon</title><h1>Solomon</h1><p>${text}</p><form action="/"><button>${ru ? "Открыть кабинет" : "Відкрити кабінет"}</button></form></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      },
    },
  )
}

self.addEventListener("fetch", (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return
  if (
    url.pathname.startsWith("/_next/static/") ||
    /^\/icon-(192|512)\.png$/.test(url.pathname) ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/mark.svg"
  ) {
    event.respondWith(
      caches.match(request, { cacheName: shell }).then((hit) => {
        if (!hit) return fetch(request)
        if (self.navigator.onLine === false || hit.headers.get("cache-control")?.includes("immutable"))
          return hit
        return fetch(request).catch(() => hit)
      }),
    )
  } else if (request.mode === "navigate" && !/^\/(?:api|_next)(?:\/|$)/.test(url.pathname)) {
    event.respondWith(navigate(request))
  }
})

self.addEventListener("push", (event) => {
  const { title, body, url } = event.data?.json() ?? {}
  if (title !== "Solomon" || url !== "/notifications" || typeof body !== "string" || !body.trim()) return
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icon-192.png",
      data: { url },
    }),
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow(event.notification.data.url))
})

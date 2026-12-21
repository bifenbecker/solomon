"use client"

import { useEffect } from "react"

let registration: Promise<ServiceWorkerRegistration> | undefined

export function registerWorker() {
  registration ??= navigator.serviceWorker
    .register("/sw.js", { scope: "/", updateViaCache: "none" })
    .then(() => navigator.serviceWorker.ready)
    .catch((error) => {
      registration = undefined
      throw error
    })
  return registration
}

export function OfflineInstaller() {
  useEffect(() => {
    if ("serviceWorker" in navigator && navigator.onLine) void registerWorker().catch(() => {})
  }, [])
  return null
}

"use client"

import { useEffect, useSyncExternalStore } from "react"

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

type Choice = { outcome: "accepted" | "dismissed" }
type InstallPrompt = Event & { prompt(): Promise<Choice | void>; userChoice: Promise<Choice> }
type InstallState = InstallPrompt | "manual" | "prompting" | "installed"

let installation: InstallState = "manual"
const listeners = new Set<() => void>()

function updateInstallation(state: InstallState) {
  installation = state
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const browser = navigator as Navigator & {
    getInstalledRelatedApps?(): Promise<{ platform: string }[]>
  }
  if (installation === "manual") {
    void browser
      .getInstalledRelatedApps?.()
      .then((apps) => {
        if (apps.some((app) => app.platform === "webapp")) updateInstallation("installed")
      })
      .catch(() => {})
  }
  return () => listeners.delete(listener)
}

export function useInstallation() {
  return useSyncExternalStore(
    subscribe,
    () => installation,
    () => null,
  )
}

export async function installApp() {
  const event = installation
  if (typeof event === "string") return
  updateInstallation("prompting")
  try {
    const choice = (await event.prompt()) ?? (await event.userChoice)
    if (choice.outcome === "accepted") updateInstallation("installed")
  } finally {
    if (installation === "prompting") updateInstallation("manual")
  }
}

export function OfflineInstaller() {
  useEffect(() => {
    if ("serviceWorker" in navigator && navigator.onLine) void registerWorker().catch(() => {})
    const standalone = window.matchMedia("(display-mode: standalone)")
    const installed = () => updateInstallation("installed")
    if (standalone.matches || ("standalone" in navigator && navigator.standalone)) {
      installed()
      return
    }
    const capture = (event: Event) => {
      event.preventDefault()
      updateInstallation(event as InstallPrompt)
    }
    window.addEventListener("beforeinstallprompt", capture)
    window.addEventListener("appinstalled", installed)
    standalone.addEventListener("change", installed)
    return () => {
      window.removeEventListener("beforeinstallprompt", capture)
      window.removeEventListener("appinstalled", installed)
      standalone.removeEventListener("change", installed)
    }
  }, [])
  return null
}

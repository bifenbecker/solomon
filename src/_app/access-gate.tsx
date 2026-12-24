"use client"

import { Activity, useEffect, useRef, useState, type ReactNode } from "react"
import { useQueryClient, type Query } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { Fingerprint } from "lucide-react"
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser"
import { api, ApiProblem, post, problemDetail } from "@/shared/api"
import { installed, navigate, prepareReload, protectPreview, resetLaunch } from "@/shared/access"
import { AccountName, type SessionState } from "@/shared/session"
import { Brand } from "@/shared/ui/brand"
import { LanguageSelector } from "@/shared/ui/language-selector"
import { Card } from "@/shared/ui/surfaces"
import { Button } from "@/shared/ui/button"
import { CabinetLoader } from "@/shared/ui/loading"
import { PasswordInput } from "@/features/auth/password"
import { signOut } from "@/features/auth/logout"
import { acceptOfflinePrf, lockOffline, offlinePrfInput } from "@/features/offline"
import { clearOffline, load, ttl, valid } from "@/features/offline/storage"

type Props = { children: ReactNode; userId?: string; deviceId?: string; lawyer?: boolean }
type Screen = "checking" | "open" | "locked" | "offline"
type Lifetime = { remainingMs: number }

async function verifyKey() {
  const [optionsJSON, { startAuthentication }] = await Promise.all([
    post<PublicKeyCredentialRequestOptionsJSON>("/api/auth/login-options"),
    import("@simplewebauthn/browser"),
  ])
  const response = await startAuthentication({
    optionsJSON,
    overrideGetOptions: (options) => {
      if (options.publicKey)
        options.publicKey.extensions = {
          ...options.publicKey.extensions,
          prf: { eval: { first: offlinePrfInput() } },
        }
      return options
    },
  })
  const result = (response.clientExtensionResults as AuthenticationExtensionsClientOutputs).prf?.results
    ?.first
  await post("/api/access", { action: "unlock", response: { ...response, clientExtensionResults: {} } })
  return result && { id: response.id, result }
}

export function AccessGate({ children, userId, deviceId, lawyer }: Props) {
  const cache = useQueryClient()
  const t = useTranslations("common")
  const [screen, setScreen] = useState<Screen>("checking")
  const [started, start] = useState(false)
  const [name, setName] = useState("")
  const [keys, setKeys] = useState(false)
  const [password, setPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [until, setUntil] = useState<number>()
  const actions = useRef<{ unlock: (password?: string) => void; retry: () => void } | null>(null)
  useEffect(protectPreview, [])
  useEffect(() => {
    let active = true
    let checking = false
    let confirming = false
    let prompted = false
    let opened = false
    let hiddenAt = 0
    let suspended = false
    let needsRefresh = false
    let deadline = 0
    let timer = 0
    let trailing = 0
    let lastTouch = 0
    let generation = 0
    let hideRequest: Promise<unknown> | undefined
    const pwa = installed()
    const peers =
      !pwa && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("solomon-access") : null
    function conceal() {
      opened = false
      document.documentElement.dataset.concealed = ""
      window.clearTimeout(timer)
      window.clearTimeout(trailing)
      setScreen("checking")
      void cache.cancelQueries()
    }
    function schedule(ms: number) {
      deadline = Date.now() + ms
      clearTimeout(timer)
      timer = window.setTimeout(() => void check(true), ms)
    }
    async function offline() {
      const current = generation
      lockOffline()
      const row = await load().catch(() => undefined)
      if (!active || current !== generation || opened) return
      setUntil(
        row &&
          row.deviceId === deviceId &&
          !row.stale &&
          "protection" in row &&
          row.protection.prf &&
          valid(row.checkedAt)
          ? row.checkedAt + ttl
          : undefined,
      )
      setScreen("offline")
    }
    async function unlock(value?: string) {
      if (!active || confirming || document.hidden) return
      confirming = true
      prompted = true
      setError("")
      setBusy(true)
      try {
        const key =
          value === undefined
            ? await verifyKey()
            : await post("/api/access", { action: "unlock", password: value }).then(() => undefined)
        if (!active) return
        if (key && deviceId) acceptOfflinePrf(key.id, key.result, deviceId)
        peers?.postMessage("unlock")
        confirming = false
        if (document.hidden) {
          hide()
          return
        }
        await check(false)
      } catch (reason) {
        if (!active) return
        if (!navigator.onLine) await offline()
        else if (reason instanceof ApiProblem && reason.status === 401) location.replace("/login")
        else setError(problemDetail(reason, t(value === undefined ? "unlockCancelled" : "unlockFailed")))
      } finally {
        confirming = false
        if (active) setBusy(false)
      }
    }
    async function check(automatic: boolean) {
      if (!active || confirming || checking || document.hidden) return
      checking = true
      const current = ++generation
      needsRefresh ||= opened
      conceal()
      try {
        if (pwa && suspended && (Date.now() - hiddenAt >= 60000 || Date.now() < hiddenAt)) {
          resetLaunch()
          lockOffline()
          hideRequest = undefined
        }
        suspended = false
        await hideRequest
        if (!active || current !== generation) return
        const me = await api<SessionState>("/api/me", { signal: AbortSignal.timeout(8000) })
        if (!active || current !== generation) return
        if (me.status === "locked") {
          lockOffline()
          setKeys(me.hasKeys)
          setPassword(!me.hasKeys)
          setScreen("locked")
          if (automatic && me.hasKeys && document.hasFocus() && !prompted) {
            checking = false
            void unlock()
          }
          return
        }
        if (
          userId &&
          (me.status === "guest" ||
            (me.actor ? me.actor.id : me.userId) !== userId ||
            (deviceId && (me.actor?.deviceId !== deviceId || me.actor.lawyer !== lawyer)))
        ) {
          cache.clear()
          lockOffline()
          if (deviceId && me.actor?.deviceId !== deviceId) await clearOffline(deviceId)
          location.replace(
            me.status === "guest" ? "/login" : me.status === "device_required" ? "/devices" : "/",
          )
          return
        }
        if (me.status !== "guest") {
          setName(me.actor ? me.actor.name : me.name)
          const { remainingMs } = await post<Lifetime>("/api/access", { action: "resume" })
          if (!active || current !== generation) return
          schedule(remainingMs)
          if (needsRefresh) {
            const requiresRefresh = ({ queryKey }: Query) =>
              !(queryKey.length === 1 && queryKey[0] === "case-search") &&
              !(queryKey.length === 2 && queryKey[0] === "case-view" && queryKey[1] === userId)
            await cache.invalidateQueries(
              { refetchType: "all", predicate: requiresRefresh },
              { cancelRefetch: false },
            )
            if (!active || current !== generation) return
            cache.removeQueries({
              predicate: (q) =>
                q.state.status === "error" &&
                q.state.error instanceof ApiProblem &&
                [403, 404].includes(q.state.error.status),
            })
            const failed = cache
              .getQueryCache()
              .getAll()
              .find(
                (q) =>
                  requiresRefresh(q) &&
                  q.state.data !== undefined &&
                  (q.state.isInvalidated || q.state.status === "error"),
              )
            if (failed) throw failed.state.error
            needsRefresh = false
          }
        }
        if (document.hidden) return
        hiddenAt = 0
        prompted = false
        opened = true
        setError("")
        start(true)
        setScreen("open")
        delete document.documentElement.dataset.concealed
      } catch (reason) {
        if (!active || current !== generation) return
        if (reason instanceof ApiProblem && reason.status === 423) {
          checking = false
          void check(automatic)
        } else await offline()
      } finally {
        if (current === generation) checking = false
      }
    }
    function hide(discarded = false) {
      if (suspended || confirming) return
      suspended = true
      hiddenAt = Date.now()
      needsRefresh ||= opened
      generation++
      checking = false
      conceal()
      if (pwa && needsRefresh && !discarded) {
        timer = window.setTimeout(lockOffline, 60000)
        hideRequest = api("/api/access", {
          method: "POST",
          keepalive: true,
          signal: AbortSignal.timeout(5000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "hide" }),
        }).catch(() => undefined)
      }
    }
    function visible() {
      if (document.hidden) hide()
      else if (hiddenAt || !opened) void check(true)
    }
    function touch() {
      if (!active || !opened || !deadline || document.hidden) return
      lastTouch = Date.now()
      void post<Lifetime>("/api/access", { action: "touch" })
        .then(({ remainingMs }) => {
          if (active && opened) schedule(remainingMs)
        })
        .catch(() => {
          if (active && opened) void check(false)
        })
    }
    function activity(event: Event) {
      if (!event.isTrusted || !opened || !deadline) return
      if (Date.now() >= deadline) {
        void check(true)
        return
      }
      clearTimeout(trailing)
      if (Date.now() - lastTouch > 30000) touch()
      else trailing = window.setTimeout(touch, 1000)
    }
    const retry = () => void check(false)
    const reconnect = () => {
      if (!opened) retry()
    }
    const focus = () => {
      if ((!opened && !prompted) || (opened && deadline && Date.now() >= deadline)) void check(true)
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) visible()
    }
    if (peers) peers.onmessage = retry
    const controller = new AbortController()
    const options = { signal: controller.signal }
    document.addEventListener("visibilitychange", visible, options)
    window.addEventListener(
      "pagehide",
      (event) => {
        const preserveAccess = pwa && opened
        hide(!event.persisted)
        if (preserveAccess) prepareReload()
      },
      options,
    )
    window.addEventListener("pageshow", restore, options)
    window.addEventListener("focus", focus, options)
    window.addEventListener("online", reconnect, options)
    window.addEventListener("solomon:locked", retry, options)
    window.addEventListener("click", navigate, options)
    for (const event of ["pointerdown", "keydown", "wheel", "touchmove"])
      window.addEventListener(event, activity, { ...options, passive: true, capture: true })
    actions.current = { unlock, retry }
    void check(true)
    return () => {
      active = false
      controller.abort()
      clearTimeout(timer)
      clearTimeout(trailing)
      peers?.close()
      delete document.documentElement.dataset.concealed
    }
  }, [cache, userId, deviceId, lawyer, t])
  return (
    <>
      {started && (
        <Activity mode={screen === "open" ? "visible" : "hidden"}>
          <AccountName value={name}>{children}</AccountName>
        </Activity>
      )}
      {screen !== "open" && (
        <main
          data-access
          className={`fixed inset-0 z-[9999] grid place-items-center overflow-auto px-3 py-8 ${screen === "checking" ? "" : "bg-background"}`}
        >
          {screen === "checking" ? (
            <CabinetLoader />
          ) : (
            <div className="w-full max-w-[29rem]">
              <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <Brand />
                <LanguageSelector />
              </header>
              <Card className="grid gap-4 rounded-2xl p-6 sm:p-9">
                <h1 className="text-2xl">{t("locked")}</h1>
                {screen === "offline" ? (
                  <>
                    <p>{t("connectionRequired")}</p>
                    {until && (
                      <Button onClick={() => location.reload()}>
                        {t("openOffline", {
                          until: new Date(until).toLocaleString(document.documentElement.lang),
                        })}
                      </Button>
                    )}
                    <Button variant="outline" onClick={() => actions.current?.retry()}>
                      {t("checkConnection")}
                    </Button>
                  </>
                ) : (
                  <>
                    {password ? (
                      <form
                        className="grid gap-3"
                        onSubmit={(event) => {
                          event.preventDefault()
                          actions.current?.unlock(
                            String(new FormData(event.currentTarget).get("password")),
                          )
                          event.currentTarget.reset()
                        }}
                      >
                        <label htmlFor="resume-password">{t("unlockPassword")}</label>
                        <PasswordInput
                          id="resume-password"
                          name="password"
                          autoComplete="current-password"
                        />
                        <Button type="submit" disabled={busy}>
                          {t("unlock")}
                        </Button>
                      </form>
                    ) : (
                      <Button disabled={busy} onClick={() => actions.current?.unlock()}>
                        <Fingerprint />
                        {t("unlock")}
                      </Button>
                    )}
                    {error && (
                      <p role="alert" className="text-sm text-destructive">
                        {error}
                      </p>
                    )}
                    {keys && (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setPassword(!password)
                          setError("")
                        }}
                      >
                        {t(password ? "unlockKey" : "unlockPassword")}
                      </Button>
                    )}
                    <Button
                      variant="link"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(t("logoutConfirm")))
                          void signOut(cache).catch(() => setError(t("error")))
                      }}
                    >
                      {t("logout")}
                    </Button>
                  </>
                )}
              </Card>
            </div>
          )}
        </main>
      )}
    </>
  )
}

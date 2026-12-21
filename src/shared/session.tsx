"use client"
import { createContext, useContext } from "react"
import type { Actor } from "@/server/access"
export type { Actor }
export type SessionState =
  | { status: "guest"; actor: null }
  | { status: "device_required"; actor: null }
  | { status: "authenticated"; actor: Actor }

type SessionKey = "solomon-invite" | "solomon-new-account"

export function readSession(key: SessionKey) {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeSession(key: SessionKey, value?: string) {
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {}
}

export const SessionContext = createContext<Actor | null>(null)
export function useActor() {
  const actor = useContext(SessionContext)
  if (!actor) throw new Error("Missing session")
  return actor
}

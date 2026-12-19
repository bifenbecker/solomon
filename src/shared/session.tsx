"use client"
import { createContext, useContext } from "react"
import type { Actor } from "@/server/access"
export type { Actor }
export const SessionContext = createContext<Actor | null>(null)
export function useActor() {
  const actor = useContext(SessionContext)
  if (!actor) throw new Error("Missing session")
  return actor
}

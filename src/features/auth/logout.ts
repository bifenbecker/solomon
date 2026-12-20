import type { QueryClient } from "@tanstack/react-query"
import { post } from "@/shared/api"
import { writeSession } from "@/shared/session"
import { clearOffline } from "../offline/storage"

export async function signOut(cache: QueryClient) {
  await post("/api/auth/sign-out")
  cache.clear()
  writeSession("solomon-invite")
  writeSession("solomon-new-account")
  await clearOffline().finally(() => location.replace("/login"))
}

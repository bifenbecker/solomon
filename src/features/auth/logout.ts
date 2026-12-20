import type { QueryClient } from "@tanstack/react-query"
import { post } from "@/shared/api"
import { clearOffline } from "../offline/storage"

export async function signOut(cache: QueryClient) {
  await post("/api/auth/sign-out")
  cache.clear()
  try {
    sessionStorage.removeItem("solomon-invite")
    sessionStorage.removeItem("solomon-new-account")
  } catch {}
  await clearOffline().finally(() => location.replace("/login"))
}

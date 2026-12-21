"use server"

import { cookies } from "next/headers"
import { getConfig } from "@/server/config"

export async function setLocale(locale: "uk" | "ru") {
  if (locale !== "uk" && locale !== "ru") throw new Error("invalid_locale")
  const store = await cookies()
  store.set("locale", locale, {
    path: "/",
    maxAge: 31536000,
    sameSite: "lax",
    secure: getConfig().origin.startsWith("https:"),
  })
}

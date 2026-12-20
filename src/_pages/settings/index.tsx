"use client"
import { useState } from "react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import { useQueryClient } from "@tanstack/react-query"
import { Bell, Languages, LogOut, MonitorSmartphone } from "lucide-react"
import { toast } from "sonner"
import { AuthSettings } from "@/features/auth"
import { signOut } from "@/features/auth/logout"
import { OfflineSettings } from "@/features/offline"
import { PushSettings } from "@/features/push"
import { useActor } from "@/shared/session"
import { Button, Card } from "@/shared/ui"

export function Settings() {
  const actor = useActor()
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const t = useTranslations("common")
  const other = useLocale() === "uk" ? "ru" : "uk"
  async function logout() {
    if (busy || !confirm(t("logoutConfirm"))) return
    setBusy(true)
    try {
      await signOut(client)
    } catch {
      toast.error(t("error"))
      setBusy(false)
    }
  }
  return (
    <section className="max-w-3xl space-y-5">
      <h1 className="text-3xl">{t("settings")}</h1>
      <Card className="space-y-4 sm:p-6">
        <div>
          <h2 className="text-xl wrap-anywhere">{actor.name}</h2>
          <p className="text-sm text-muted-foreground">{t(actor.lawyer ? "lawyer" : "client")}</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-y py-2">
          {t("language")}
          <Button
            lang={other}
            variant="ghost"
            onClick={() => {
              document.cookie = `locale=${other}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`
              location.reload()
            }}
          >
            <Languages />
            {other === "uk" ? "Українська" : "Русский"}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href="/devices">
              <MonitorSmartphone />
              {t("devices")}
            </a>
          </Button>
          <Button asChild variant="outline">
            <Link href="/notifications">
              <Bell />
              {t("notifications")}
            </Link>
          </Button>
        </div>
      </Card>
      <AuthSettings />
      <PushSettings />
      <OfflineSettings />
      <Button disabled={busy} onClick={logout} variant="destructive">
        <LogOut />
        {t("logout")}
      </Button>
    </section>
  )
}

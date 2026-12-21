"use client"

import Link from "next/link"
import { useSyncExternalStore } from "react"
import { MailOpen } from "lucide-react"
import { useTranslations } from "next-intl"
import { AuthForm } from "@/features/auth/form"
import { readSession } from "@/shared/session"
import { Brand } from "@/shared/ui/brand"
import { cn } from "@/shared/lib/utils"
import { buttonVariants } from "@/shared/ui/button"
import { LanguageSelector } from "@/shared/ui/language-selector"
import { Card } from "@/shared/ui/surfaces"

function storedInvitation() {
  return !!readSession("solomon-invite")
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify)
  return () => window.removeEventListener("storage", notify)
}

export function AuthPage({ registering, invited }: { registering: boolean; invited: boolean }) {
  const t = useTranslations("auth")
  const stored = useSyncExternalStore(subscribe, storedInvitation, () => false)
  const invitation = invited || stored
  const target = registering ? "/login" : "/register"
  return (
    <main className="flex min-h-dvh items-center justify-center px-3 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-10">
      <div className="w-full max-w-[29rem]">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3 px-1 sm:mb-7">
          <Brand className="sm:text-3xl sm:[&_svg]:size-12" />
          <LanguageSelector />
        </header>
        <Card className="rounded-2xl px-5 pt-6 pb-3 sm:px-9 sm:pt-8 sm:pb-5">
          <h1 className="text-[1.75rem] leading-tight sm:text-[2rem]">
            {t(registering ? "registerTitle" : "loginTitle")}
          </h1>
          {invitation || registering ? (
            <p className="mt-2 text-sm leading-5 text-muted-foreground">
              {t(invitation ? "invited" : "lawyer")}
            </p>
          ) : null}
          <AuthForm registering={registering} invited={invitation} />
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-1.5 border-t pt-3 text-center text-sm text-muted-foreground">
            <span>{t(registering ? "existing" : "new")}</span>
            <Link
              className={cn(buttonVariants({ variant: "link" }), "px-0")}
              href={invitation ? `${target}?invite=1` : target}
            >
              {t(registering ? "login" : "register")}
            </Link>
          </div>
        </Card>
        {!invitation && (
          <div className="mt-3 flex justify-center">
            <a
              className={cn(buttonVariants({ variant: "ghost" }), "font-medium text-muted-foreground")}
              href="/invite"
            >
              <MailOpen aria-hidden="true" />
              {t("inviteCode")}
            </a>
          </div>
        )}
      </div>
    </main>
  )
}

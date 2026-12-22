"use client"

import { useLocale, useTranslations } from "next-intl"
import { useTransition } from "react"
import { toast } from "sonner"
import { Button } from "./button"
import { setLocale } from "./set-locale"

const languages = [
  { locale: "uk", label: "UA", name: "Українська" },
  { locale: "ru", label: "RU", name: "Русский" },
] as const

export function LanguageSelector() {
  const current = useLocale()
  const t = useTranslations("common")
  const [pending, startTransition] = useTransition()
  return (
    <fieldset
      aria-label={t("language")}
      aria-busy={pending}
      disabled={pending}
      className="inline-grid shrink-0 grid-cols-2 rounded-full bg-secondary p-0.5 inset-ring inset-ring-primary/10 sm:p-1"
    >
      {languages.map(({ locale, label, name }) => (
        <Button
          key={locale}
          type="button"
          variant="ghost"
          lang={locale}
          title={name}
          aria-label={`${label} — ${name}`}
          aria-pressed={current === locale}
          className="min-w-11 rounded-full px-2 whitespace-nowrap hover:bg-primary/10 aria-pressed:bg-primary aria-pressed:font-bold aria-pressed:text-primary-foreground aria-pressed:shadow-sm aria-pressed:hover:bg-primary"
          onClick={() => {
            if (current === locale) return
            startTransition(async () => {
              try {
                await setLocale(locale)
              } catch {
                toast.error(t("languageError"))
              }
            })
          }}
        >
          {label}
        </Button>
      ))}
    </fieldset>
  )
}

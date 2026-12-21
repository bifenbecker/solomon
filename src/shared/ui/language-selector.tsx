"use client"

import { useLocale, useTranslations } from "next-intl"
import { Button } from "./button"

const languages = [
  { locale: "uk", label: "UA", name: "Українська" },
  { locale: "ru", label: "RU", name: "Русский" },
]

export function LanguageSelector() {
  const current = useLocale()
  const t = useTranslations("common")
  return (
    <fieldset
      aria-label={t("language")}
      className="inline-flex shrink-0 rounded-full bg-secondary p-1 inset-ring inset-ring-primary/10"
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
          className="min-w-11 rounded-full px-3 hover:bg-primary/10 aria-pressed:bg-primary aria-pressed:font-bold aria-pressed:text-primary-foreground aria-pressed:shadow-sm aria-pressed:hover:bg-primary"
          onClick={() => {
            if (current === locale) return
            document.cookie = `locale=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`
            location.reload()
          }}
        >
          {label}
        </Button>
      ))}
    </fieldset>
  )
}

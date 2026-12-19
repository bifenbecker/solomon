"use client"
import { useTranslations } from "next-intl"
import { Button } from "@/shared/ui/button"
export default function ErrorBoundary({ reset }: { reset: () => void }) {
  const t = useTranslations("common")
  return (
    <section role="alert" className="mx-auto my-16 max-w-sm p-5 text-center">
      <h1 className="mb-4 text-xl font-bold">{t("error")}</h1>
      <Button onClick={reset}>{t("retry")}</Button>
    </section>
  )
}

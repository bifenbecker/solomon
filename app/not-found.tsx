"use client"
import { useTranslations } from "next-intl"
import Link from "next/link"
export default function NotFound() {
  const t = useTranslations("common")
  return (
    <main className="mx-auto my-16 max-w-sm p-5 text-center">
      <h1 className="mb-4 text-xl font-bold">{t("notFound")}</h1>
      <Link className="underline" href="/">
        {t("back")}
      </Link>
    </main>
  )
}

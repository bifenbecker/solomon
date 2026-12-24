"use client"

import { Copy, RefreshCw } from "lucide-react"
import { useFormatter, useTranslations } from "next-intl"
import { toast } from "sonner"
import type { Company } from "@/entities/case/company"
import type { Party } from "@/entities/case/parties"
import { Button } from "@/shared/ui"

export function CompanyFields({ company }: { company: Company }) {
  const t = useTranslations("cases")
  const format = useFormatter()
  const fields = [
    ["code", company.code],
    ["name", company.name],
    ["shortName", company.shortName],
    ["address", company.address],
    ["director", company.director],
    ["directorGen", company.directorGen],
    ["kved", [company.kvedNumber, company.kved].filter(Boolean).join(" ")],
    ["inn", company.inn],
    ["innDate", company.innDate],
    ["sourceDate", company.sourceDate],
    [
      "checkedAt",
      format.dateTime(new Date(company.checkedAt), {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "Europe/Kyiv",
      }),
    ],
  ] as const
  return (
    <dl className="divide-y text-sm wrap-anywhere">
      {fields.map(
        ([key, value]) =>
          value && (
            <div key={key} className="py-1">
              <dt className="text-muted-foreground">{t(`companyUi.${key}`)}</dt>
              <dd className="flex items-center justify-between gap-2">
                <span className="select-text">{value}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`${t("copy")}: ${t(`companyUi.${key}`)}`}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(value)
                      toast.success(t("copied"))
                    } catch {
                      toast.error(t("copyError"))
                    }
                  }}
                >
                  <Copy />
                </Button>
              </dd>
            </div>
          ),
      )}
    </dl>
  )
}

export function CompanyDetails({ party, onRefresh }: { party: Party; onRefresh?: () => void }) {
  const t = useTranslations("cases.companyUi")
  if (!party.code) return null
  return (
    <details className="text-sm">
      <summary className="cursor-pointer py-2 font-medium text-primary">
        {t("code")}: {party.code}
      </summary>
      {party.company ? (
        <CompanyFields company={party.company} />
      ) : (
        <p className="text-muted-foreground">{t("missing")}</p>
      )}
      {onRefresh && (
        <Button type="button" size="sm" variant="outline" onClick={onRefresh}>
          <RefreshCw />
          {t("refresh")}
        </Button>
      )}
    </details>
  )
}

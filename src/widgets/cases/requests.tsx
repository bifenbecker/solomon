"use client"

import { useQuery } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { ChevronRight, MailOpen } from "lucide-react"
import Link from "next/link"
import { api } from "@/shared/api"
import { useActor } from "@/shared/session"
import { Badge, buttonVariants, Card } from "@/shared/ui"
import { LoadError } from "./common"
import { VerifyRequest } from "./verification"

type Request = {
  caseId: string
  number: string
  userId: string
  name: string
  leadName: string
  role: "lawyer" | "client"
  status: "pending" | "rejected" | "revoked"
  incoming: boolean
  requestUpdatedAt: string
}

export function Invitations() {
  const t = useTranslations("cases")
  const actor = useActor()
  const invites = useQuery({
    queryKey: ["members", "invitations", actor.id],
    queryFn: () => api<{ items: Request[] }>("/api/invites"),
    gcTime: 0,
  })
  if (invites.isError) return <LoadError retry={() => invites.refetch()} message={t("requestsError")} />
  if (!invites.data?.items.length) return null
  return (
    <Card className="space-y-2 rounded-2xl sm:p-6">
      <h2 className="flex items-center gap-2 font-heading text-[22px] font-semibold text-primary">
        <MailOpen className="size-5" />
        {t("invitations")} · {invites.data.items.length}
      </h2>
      <ul className="max-h-[30dvh] divide-y overflow-y-auto">
        {invites.data.items.map((request) => (
          <li
            key={`${request.caseId}-${request.userId}-${request.incoming}`}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <div className="min-w-0 flex-1 basis-44 text-sm wrap-anywhere">
              <strong className="font-semibold text-primary">№ {request.number}</strong> ·{" "}
              {t(request.role)}
              <p className="mt-1 text-muted-foreground">
                {request.incoming ? request.name : `${t("lead")}: ${request.leadName}`}
              </p>
            </div>
            {request.incoming ? (
              <Link
                href={`/cases/${request.caseId}?tab=members`}
                className={buttonVariants({ size: "sm", variant: "outline" })}
              >
                {t("review")}
                <ChevronRight />
              </Link>
            ) : request.status === "pending" ? (
              <VerifyRequest
                key={request.requestUpdatedAt}
                caseId={request.caseId}
                number={request.number}
                userId={request.userId}
                name={request.leadName}
                requestUpdatedAt={request.requestUpdatedAt}
              />
            ) : (
              <Badge variant="secondary">{t(request.status)}</Badge>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { KeyRound, UserRound } from "lucide-react"
import { toast } from "sonner"
import { api, post, problemDetail } from "@/shared/api"
import { useActor } from "@/shared/session"
import { Badge, Button, Card } from "@/shared/ui"
import type { CaseItem, Member } from "@/entities/case"
import { CaseConfirmation, InviteMember, useInvalidation } from "@/features/cases"
import { CaseLoading, LoadError } from "./common"
import { Fingerprints, VerifyRequest } from "./verification"

type Action = "reject" | "revoke" | "transfer" | "leave"
type Command = { action: Action; member: Member }

async function shareParties(caseId: string) {
  const path = `/api/cases/${caseId}`
  const { parties, updatedAt } = await api<CaseItem>(path)
  if (!parties) return
  const { recipients, reshare } = await import("@/shared/crypto")
  const cipher = await reshare(parties, `parties:${caseId}`, await recipients(caseId))
  await post(path, { parties: cipher, updatedAt }, "PATCH")
}

export function CaseMembers({ item }: { item: CaseItem }) {
  const t = useTranslations("cases")
  const actor = useActor()
  const router = useRouter()
  const refresh = useInvalidation()
  const [dialog, setDialog] = useState<Command>()
  const lead = item.role === "lead"
  const path = `/api/cases/${item.id}/members`
  const members = useQuery({
    queryKey: ["members", "case", actor.id, item.id, item.role],
    queryFn: ({ signal }) => api<{ items: Member[] }>(path, { signal }),
    retry: false,
    gcTime: 0,
  })
  const share = useMutation({
    mutationFn: () => shareParties(item.id),
    onSuccess() {
      void refresh("cases")
      toast.success(t("shared"))
    },
  })
  const change = useMutation({
    mutationFn: ({ action, member }: Command) =>
      post(path, {
        action,
        userId: member.userId,
        ...(member.status === "pending" && {
          role: member.role,
          requestUpdatedAt: member.requestUpdatedAt,
        }),
      }),
    onSuccess(_, { action }) {
      setDialog(undefined)
      toast.success(t(`success.${action}`))
      if (action === "leave") router.replace("/cases")
      void refresh("members", "cases", "materials", "calendar")
    },
    onError() {
      void members.refetch()
    },
  })
  function open(action: Action, member: Member) {
    change.reset()
    setDialog({ action, member })
  }
  if (members.isError) return <LoadError retry={() => members.refetch()} />
  if (!members.data) return <CaseLoading />
  const pending = members.data.items.filter((member) => member.status === "pending")
  const active = members.data.items.filter((member) => member.status === "active")
  function entry(member: Member) {
    const self = member.userId === actor.id
    return (
      <li
        key={member.userId}
        className="flex flex-wrap items-start justify-between gap-3 py-4 last:pb-0"
      >
        <div className="flex min-w-0 flex-1 basis-52 items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-primary @xl:flex">
            <UserRound className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-medium wrap-anywhere">
                {member.name}
                {self && ` · ${t("you")}`}
              </h3>
              <Badge variant={member.role === "lead" ? "default" : "secondary"}>{t(member.role)}</Badge>
            </div>
            <details>
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-primary">
                {t("keys")}
              </summary>
              <Fingerprints values={member.fingerprints} />
            </details>
          </div>
        </div>
        {lead && !self && (
          <div className="flex flex-wrap gap-2">
            {member.status === "pending" ? (
              <>
                {member.requestUpdatedAt && (
                  <VerifyRequest
                    key={member.requestUpdatedAt}
                    caseId={item.id}
                    number={item.number}
                    userId={member.userId}
                    requestUpdatedAt={member.requestUpdatedAt}
                    onApproved={() => {
                      if (member.role === "lawyer" && item.parties) share.mutate()
                    }}
                  />
                )}
                <Button size="sm" variant="outline" onClick={() => open("reject", member)}>
                  {t("action.reject")}
                </Button>
              </>
            ) : (
              <>
                {member.role === "lawyer" && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={share.isPending}
                    onClick={() => open("transfer", member)}
                  >
                    {t("action.transfer")}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => open("revoke", member)}
                >
                  {t("action.revoke")}
                </Button>
              </>
            )}
          </div>
        )}
        {self && !lead && (
          <Button size="sm" variant="outline" onClick={() => open("leave", member)}>
            {t("action.leave")}
          </Button>
        )}
      </li>
    )
  }
  return (
    <div className="space-y-4">
      {pending.length > 0 && (
        <Card className="border-warning/40 sm:p-5">
          <h2 className="font-heading text-xl font-semibold text-primary">{t("requests")}</h2>
          <ul className="divide-y">{pending.map(entry)}</ul>
        </Card>
      )}
      <Card className="sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
          <h2 className="font-heading text-xl font-semibold text-primary">
            {t("members")} · {active.length}
          </h2>
          {lead && <InviteMember caseId={item.id} />}
        </div>
        <ul className="divide-y">{active.map(entry)}</ul>
        {lead && item.parties && active.some((member) => member.role === "lawyer") && (
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
            <Button
              variant="outline"
              size="sm"
              disabled={share.isPending}
              onClick={() => share.mutate()}
            >
              <KeyRound />
              {t(share.isPending ? "sharing" : "share")}
            </Button>
            {share.isError && (
              <p role="alert" className="text-sm text-destructive">
                {problemDetail(share.error, t("shareError"))}
              </p>
            )}
          </div>
        )}
      </Card>
      {dialog && (
        <CaseConfirmation
          title={t(`action.${dialog.action}`)}
          description={t(`confirm.${dialog.action}`, {
            name: dialog.member.name,
            role: t(dialog.member.role),
          })}
          busy={change.isPending}
          disabled={change.error?.message === "request_changed"}
          destructive={dialog.action !== "transfer"}
          error={change.isError ? problemDetail(change.error, t("actionError")) : undefined}
          onClose={() => setDialog(undefined)}
          onConfirm={() => change.mutate(dialog)}
        />
      )}
    </div>
  )
}

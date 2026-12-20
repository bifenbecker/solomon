"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { Fingerprint, KeyRound, UserRound } from "lucide-react"
import { toast } from "sonner"
import { api, post } from "@/shared/api"
import { useActor } from "@/shared/session"
import { Badge, Button, Card } from "@/shared/ui"
import type { CaseItem, Member } from "@/entities/case"
import { CaseConfirmation, InviteMember, useInvalidation } from "@/features/cases"
import { CaseLoading, LoadError } from "./common"

type Action = "approve" | "reject" | "revoke" | "transfer" | "leave"
type Command = { action: Action; member: Member }

function Fingerprints({ member }: { member: Member }) {
  const t = useTranslations("cases")
  return (
    <div className="space-y-2">
      {member.fingerprints.length ? (
        member.fingerprints.map((value) => (
          <code className="block rounded-lg bg-muted p-3 text-sm break-all select-all" key={value}>
            {value
              .toUpperCase()
              .match(/.{1,4}/g)
              ?.join(" ")}
          </code>
        ))
      ) : (
        <p className="text-sm text-warning">{t("noKeys")}</p>
      )}
    </div>
  )
}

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
  const [verified, setVerified] = useState(false)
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
        fingerprints: action === "approve" ? member.fingerprints : undefined,
      }),
    onSuccess(_, { action, member }) {
      setDialog(undefined)
      toast.success(t(`success.${action}`))
      if (action === "approve" && member.role === "lawyer" && item.parties) share.mutate()
      if (action === "leave") router.replace("/cases")
      void refresh("members", "cases", "materials", "calendar")
    },
    onError() {
      void members.refetch()
    },
  })
  function open(action: Action, member: Member) {
    setVerified(false)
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
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-primary sm:flex">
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
              <Fingerprints member={member} />
            </details>
          </div>
        </div>
        {lead && !self && (
          <div className="flex flex-wrap gap-2">
            {member.status === "pending" ? (
              <>
                <Button size="sm" onClick={() => open("approve", member)}>
                  <Fingerprint />
                  {t("review")}
                </Button>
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
                {t("shareError")}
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
          disabled={
            change.error?.message === "request_changed" ||
            (dialog.action === "approve" &&
              (!verified || !dialog.member.fingerprints.length || change.isError))
          }
          destructive={dialog.action !== "approve" && dialog.action !== "transfer"}
          error={change.isError ? t(memberError(change.error.message)) : undefined}
          onClose={() => setDialog(undefined)}
          onConfirm={() => change.mutate(dialog)}
        >
          {dialog.action === "approve" && (
            <>
              <Fingerprints member={dialog.member} />
              <label className="flex min-h-11 items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-primary"
                  checked={verified}
                  onChange={(event) => setVerified(event.target.checked)}
                />
                {t("verified")}
              </label>
            </>
          )}
        </CaseConfirmation>
      )}
    </div>
  )
}

function memberError(code: string) {
  switch (code) {
    case "fingerprints_changed":
      return "keysChanged"
    case "request_changed":
      return "requestChanged"
    case "history_pending":
      return "historyPending"
    case "parties_pending":
      return "shareError"
    default:
      return "actionError"
  }
}

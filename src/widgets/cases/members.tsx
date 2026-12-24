"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { KeyRound } from "lucide-react"
import { toast } from "sonner"
import { api, post, problemDetail } from "@/shared/api"
import { useActor } from "@/shared/session"
import {
  Button,
  Card,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui"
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
  await post(path, { parties: cipher, partiesVersion: 2, updatedAt }, "PATCH")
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
    const action = self
      ? lead
        ? null
        : "leave"
      : lead
        ? member.status === "pending"
          ? "reject"
          : "revoke"
        : null
    const initials = member.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0])
      .join("")
      .toUpperCase()
    return (
      <li key={member.userId} className="flex items-center gap-3 py-4 last:pb-0">
        <span
          aria-hidden="true"
          className="hidden size-10 shrink-0 place-items-center rounded-full bg-secondary font-medium text-primary @md:grid"
        >
          {initials}
        </span>
        <div className="min-w-0 flex-1 wrap-anywhere">
          <h3>
            {member.name}
            {self && ` · ${t("you")}`}
          </h3>
          <p className="text-sm text-muted-foreground">{t(member.role)}</p>
        </div>
        {action === "reject" && member.requestUpdatedAt ? (
          <VerifyRequest
            key={member.requestUpdatedAt}
            caseId={item.id}
            number={item.number}
            userId={member.userId}
            name={member.name}
            requestUpdatedAt={member.requestUpdatedAt}
            onReject={() => open("reject", member)}
            onApproved={() => {
              if (member.role === "lawyer" && item.parties) share.mutate()
            }}
          />
        ) : (
          <Dialog>
            <DialogTrigger render={<Button variant="ghost" size="sm" />}>
              <KeyRound />
              {t("membersUi.keys")}
              <span className="sr-only"> · {member.name}</span>
            </DialogTrigger>
            <DialogContent className="wrap-anywhere">
              <DialogHeader>
                <DialogTitle>{t("membersUi.compare")}</DialogTitle>
                <h3 className="font-heading text-lg font-semibold">{member.name}</h3>
                <DialogDescription>{t(self ? "membersUi.show" : "membersUi.help")}</DialogDescription>
              </DialogHeader>
              <Fingerprints values={member.fingerprints} />
              {action && (
                <DialogFooter>
                  {action === "revoke" && member.role === "lawyer" && (
                    <DialogClose
                      render={<Button variant="outline" />}
                      disabled={share.isPending}
                      onClick={() => open("transfer", member)}
                    >
                      {t("action.transfer")}
                    </DialogClose>
                  )}
                  <DialogClose
                    render={<Button variant="outline" className="text-destructive" />}
                    onClick={() => open(action, member)}
                  >
                    {t(`action.${action}`)}
                  </DialogClose>
                </DialogFooter>
              )}
            </DialogContent>
          </Dialog>
        )}
      </li>
    )
  }
  return (
    <div className="@container space-y-4">
      <Card className="rounded-2xl sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-heading text-[22px] font-semibold text-primary">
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
      {pending.length > 0 && (
        <Card className="rounded-2xl sm:p-6">
          <h2 className="font-heading text-[22px] font-semibold text-primary">
            {t("membersUi.requests")} · {pending.length}
          </h2>
          <ul className="divide-y">{pending.map(entry)}</ul>
        </Card>
      )}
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

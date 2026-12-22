"use client"

import { useState } from "react"
import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex } from "@noble/hashes/utils.js"
import { useMutation, useQuery } from "@tanstack/react-query"
import { KeyRound } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import type { RequestVerification } from "@/entities/case"
import { useInvalidation } from "@/features/cases"
import { api, post, problemDetail } from "@/shared/api"
import { useActor } from "@/shared/session"
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui"
import { LoadError } from "./common"

function comparisonCode(pair: RequestVerification) {
  const requester = [pair.userId, pair.fingerprints.toSorted()]
  const lead = [pair.leadId, pair.leadFingerprints.toSorted()]
  const users = pair.userId < pair.leadId ? [requester, lead] : [lead, requester]
  const bytes = new TextEncoder().encode(JSON.stringify(["solomon:verification:1", ...users]))
  const digits = BigInt(`0x${bytesToHex(sha256(bytes))}`)
    .toString()
    .slice(-60)
    .padStart(60, "0")
  return digits
    .match(/.{15}/g)
    ?.map((line) => line.match(/.{5}/g)?.join(" "))
    .join("\n")
}

export function Fingerprints({ values }: { values: string[] }) {
  const t = useTranslations("cases")
  if (!values.length) return <p className="text-sm text-warning">{t("noKeys")}</p>
  return (
    <div className="space-y-2">
      {values.map((value) => (
        <code
          dir="ltr"
          className="block rounded-xl bg-muted p-4 text-base leading-6 text-primary select-all"
          key={value}
        >
          {value
            .toUpperCase()
            .match(/.{1,4}/g)
            ?.join(" ")}
        </code>
      ))}
    </div>
  )
}

type Props = {
  caseId: string
  number: string
  userId: string
  name: string
  requestUpdatedAt: string
  onApproved?: () => void
  onReject?: () => void
}

export function VerifyRequest(props: Props) {
  const t = useTranslations("cases")
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="ghost" size="sm" />}>
        <KeyRound />
        {t(props.onReject ? "membersUi.request" : "membersUi.compare")}
        <span className="sr-only"> · {props.name}</span>
      </DialogTrigger>
      {open && <Verification {...props} close={() => setOpen(false)} />}
    </Dialog>
  )
}

function Verification({
  caseId,
  number,
  userId,
  name,
  requestUpdatedAt,
  onApproved,
  onReject,
  close,
}: Props & { close: () => void }) {
  const t = useTranslations("cases")
  const actor = useActor()
  const refresh = useInvalidation()
  const [checked, setChecked] = useState("")
  const review = useQuery({
    queryKey: ["members", "verification", actor.deviceId, caseId, userId, requestUpdatedAt],
    queryFn: ({ signal }) =>
      api<RequestVerification>(`/api/invites/verify?${new URLSearchParams({ caseId, userId })}`, {
        signal,
      }),
    retry: false,
    gcTime: 0,
    refetchInterval: 3000,
  })
  const local = useQuery({
    queryKey: ["devices", "verification", actor.deviceId],
    queryFn: async () => {
      const { unlockVault } = await import("@/shared/crypto/vault")
      const vault = await unlockVault()
      if (vault.id !== actor.deviceId || vault.userId !== actor.id) throw new Error("invalidKey")
      return vault.fingerprint
    },
    retry: false,
    gcTime: 0,
  })
  const change = useMutation({
    mutationFn: ({
      action,
      pair,
    }: {
      action: "verify" | "approve" | "mismatch"
      pair: RequestVerification
    }) =>
      post(`/api/cases/${caseId}/members`, {
        action,
        userId,
        requestUpdatedAt,
        role: pair.role,
        leadId: pair.leadId,
        fingerprints: pair.fingerprints,
        leadFingerprints: pair.leadFingerprints,
      }),
    onSuccess(_, { action }) {
      setChecked("")
      if (action === "verify") return refresh("members")
      close()
      toast.success(t(action === "approve" ? "success.approve" : "success.reject"))
      if (action === "approve") onApproved?.()
      void refresh("members", "cases", "materials", "calendar")
    },
    onError() {
      setChecked("")
      void refresh("members", "devices")
    },
  })
  const pair = review.data
  const lead = actor.id === pair?.leadId
  const mine = lead ? pair?.leadFingerprints : pair?.fingerprints
  const ready = pair && pair.fingerprints.length > 0 && pair.leadFingerprints.length > 0
  const valid = ready && !local.isError && local.data && mine?.includes(local.data)
  const code = valid ? comparisonCode(pair) : undefined
  const both = pair?.confirmation === "both"
  const leadConfirmed = both || pair?.confirmation === "lead"
  const requesterConfirmed = both || pair?.confirmation === "requester"
  const confirmed = lead ? leadConfirmed : requesterConfirmed
  const approve = lead && both
  const action = approve ? "approve" : "verify"
  const checkId = `${action}:${code}`
  const changed =
    review.error?.message === "not_found" ||
    (pair && (pair.userId !== userId || pair.requestUpdatedAt !== requestUpdatedAt))
  return (
    <DialogContent className="@container wrap-anywhere">
      <DialogHeader>
        <DialogTitle>
          {t("membersUi.compare")} · № {number}
        </DialogTitle>
        <h3 className="font-heading text-lg font-semibold">{name}</h3>
        <DialogDescription>{t("verification.help")}</DialogDescription>
      </DialogHeader>
      {changed ? (
        <p role="alert">{t("requestChanged")}</p>
      ) : review.isError ? (
        <LoadError retry={() => review.refetch()} />
      ) : !pair || local.isPending ? (
        <output>{t("working")}</output>
      ) : (
        <>
          {code ? (
            <code
              dir="ltr"
              className="rounded-xl bg-muted p-3 text-center text-base leading-relaxed font-semibold whitespace-pre-wrap text-primary tabular-nums select-all @xs:text-2xl"
            >
              {code}
            </code>
          ) : (
            <p role="alert" className="text-sm text-destructive">
              {ready ? t("verification.localError") : t("noKeys")}
            </p>
          )}
          <div className="space-y-2 text-sm" aria-live="polite">
            {[
              { id: pair.leadId, name: pair.leadName, role: t("lead"), confirmed: leadConfirmed },
              { id: pair.userId, name: pair.name, role: t(pair.role), confirmed: requesterConfirmed },
            ].map((person) => (
              <p key={person.id} className="flex flex-wrap justify-between gap-x-3">
                <strong className="wrap-anywhere">
                  {person.name} · {person.role}
                  {person.id === actor.id && ` · ${t("you")}`}
                </strong>
                <span className={person.confirmed ? "text-success" : "text-muted-foreground"}>
                  {t(person.confirmed ? "verification.confirmed" : "verification.waiting")}
                </span>
              </p>
            ))}
          </div>
          <details>
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-primary">
              {t("keys")}
            </summary>
            <p className="mb-2 text-sm font-medium wrap-anywhere">
              {t("lead")} · {pair.leadName}
            </p>
            <Fingerprints values={pair.leadFingerprints} />
            <p className="mt-4 mb-2 text-sm font-medium wrap-anywhere">
              {t(pair.role)} · {pair.name}
            </p>
            <Fingerprints values={pair.fingerprints} />
          </details>
          {code && (!confirmed || approve) ? (
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input
                type="checkbox"
                required
                className="size-5 shrink-0 accent-primary"
                checked={checked === checkId}
                disabled={change.isPending}
                onChange={(event) => setChecked(event.target.checked ? checkId : "")}
              />
              {approve
                ? t("verification.grant", { name: pair.name, role: t(pair.role), number })
                : t("verification.checked")}
            </label>
          ) : confirmed && code ? (
            <output className="text-sm">{t(both ? "pending" : "verification.wait")}</output>
          ) : null}
          {change.isError && (
            <p role="alert" className="text-sm text-destructive">
              {change.error.message === "fingerprints_changed"
                ? t("keysChanged")
                : change.error.message === "verification_required"
                  ? t("verification.wait")
                  : problemDetail(change.error, t("actionError"))}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              className="text-destructive"
              disabled={!ready || change.isPending}
              onClick={() => change.mutate({ action: "mismatch", pair })}
            >
              {t("verification.mismatch")}
            </Button>
            {!confirmed || approve ? (
              <Button
                disabled={!code || checked !== checkId || change.isPending}
                onClick={() => change.mutate({ action, pair })}
              >
                {t(approve ? "action.approve" : "verification.match")}
              </Button>
            ) : (
              <DialogClose render={<Button variant="outline" />}>{t("verification.close")}</DialogClose>
            )}
          </DialogFooter>
        </>
      )}
      {onReject && (
        <DialogClose
          render={<Button variant="ghost" className="text-destructive" />}
          disabled={change.isPending || changed}
          onClick={onReject}
        >
          {t("action.reject")}
        </DialogClose>
      )}
    </DialogContent>
  )
}

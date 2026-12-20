"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { LoaderCircle, Paperclip, Send, Upload, X } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { useDraft } from "@/features/offline"
import { translate } from "@/features/offline/locale"
import { useActor } from "@/shared/session"
import { Button, FieldError, Textarea } from "@/shared/ui"
import { accessLost, send, type Scope } from "./model"

export function Composer({
  scope,
  maxFileBytes,
  drafts,
  onDenied,
}: {
  scope: Scope
  maxFileBytes: number
  drafts: Map<string, string>
  onDenied: (error: unknown) => void
}) {
  const t = useTranslations("materials")
  const locale = useLocale()
  const actor = useActor()
  const client = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const chat = scope.kind === "chat"
  const key = scope.clientId ?? ""
  const { draft, persist, trackDraft } = useDraft(actor, scope.caseId, scope.clientId)
  const [edited, setEdited] = useState(() => (chat ? drafts.get(key) : ""))
  const text = edited ?? draft ?? ""
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const docs = scope.kind === "documents"
  const keys = useQuery({
    queryKey: ["members", "material-keys", actor.deviceId, scope.caseId, scope.clientId],
    queryFn: async () => (await import("@/shared/crypto")).recipients(scope.caseId, scope.clientId),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  })
  const valid = docs ? !!file : !!text.trim() || !!file
  const action = docs ? t("upload") : chat ? t("send") : t("save")
  const limit = t("limit", { mb: maxFileBytes / 1024 / 1024 })
  useEffect(() => {
    if (accessLost(keys.error)) onDenied(keys.error)
  }, [keys.error, onDenied])

  function edit(value: string) {
    setEdited(value)
    if (!chat) return
    drafts.set(key, value)
    void persist(value).catch(() => toast.error(translate(locale)("notSaved"), { id: "draft" }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid || busy || !keys.data || keys.isError) return
    if (!navigator.onLine && (!chat || file)) {
      setError(t("onlineOnly"))
      return
    }
    setError("")
    setBusy(true)
    const unchanged = trackDraft()
    try {
      const state = await send(scope, text.trim(), file, keys.data)
      if (!chat || (unchanged() && (drafts.get(key) ?? draft) === text)) edit("")
      setFile(null)
      if (state === "sent") {
        void client.invalidateQueries({ queryKey: ["materials", scope.caseId] })
        if (!chat) toast.success(t("saved"))
      }
    } catch (reason) {
      if (accessLost(reason)) {
        onDenied(reason)
      } else if (reason instanceof Error && reason.message === "recipients_changed") {
        setError(t("changed"))
        void keys.refetch()
      } else if (reason instanceof Error && reason.message === "storage_limit") {
        setError(t("storageLimit"))
      } else if (reason instanceof Error && reason.message === "rate_limit") {
        setError(t("rateLimit"))
      } else {
        setError(t("sendError"))
      }
    } finally {
      setBusy(false)
    }
  }

  if (accessLost(keys.error)) return null
  return (
    <form onSubmit={submit} className="space-y-2 bg-card p-3 sm:p-4">
      {file && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3 text-sm">
          <span className="truncate">{file.name}</span>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t("remove")}
            disabled={busy}
            onClick={() => setFile(null)}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        {scope.kind !== "notes" && (
          <>
            <input
              type="file"
              ref={input}
              hidden
              onChange={(event) => {
                const selected = event.target.files?.[0]
                event.target.value = ""
                if (!selected) return
                const tooBig = selected.size > maxFileBytes
                setError(tooBig ? limit : "")
                setFile(tooBig ? null : selected)
              }}
            />
            <Button
              type="button"
              variant={docs ? "outline" : "ghost"}
              size={docs ? "default" : "icon"}
              aria-label={t("attach")}
              title={`${t("attach")} · ${limit}`}
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              <Paperclip aria-hidden="true" />
              {docs && t("attach")}
            </Button>
          </>
        )}
        {!docs && (
          <Textarea
            aria-label={chat ? t("message") : t("note")}
            placeholder={chat ? t("message") : t("note")}
            rows={chat ? 1 : 3}
            className={chat ? "max-h-44 min-h-11 flex-1" : "min-h-24"}
            value={text}
            onChange={(event) => edit(event.target.value)}
            maxLength={8000}
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            onKeyDown={(event) => {
              if (chat && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }}
          />
        )}
        <Button
          type="submit"
          className="ml-auto"
          size={chat ? "icon" : "default"}
          aria-label={action}
          title={action}
          disabled={busy || !valid || !keys.data || keys.isError}
        >
          {busy ? (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          ) : docs ? (
            <Upload aria-hidden="true" />
          ) : (
            <Send aria-hidden="true" />
          )}
          {!chat && action}
        </Button>
      </div>
      {docs && <p className="text-sm text-muted-foreground">{limit}</p>}
      {busy && <output className="block text-sm text-muted-foreground">{t("sending")}</output>}
      <FieldError>{error}</FieldError>
      {keys.isError && (
        <div className="flex flex-wrap items-center gap-2">
          <FieldError>{t("keysError")}</FieldError>
          <Button type="button" variant="outline" size="sm" onClick={() => void keys.refetch()}>
            {t("retry")}
          </Button>
        </div>
      )}
    </form>
  )
}

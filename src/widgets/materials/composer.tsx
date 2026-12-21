"use client"

import {
  memo,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type Ref,
} from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { FileText, LoaderCircle, Paperclip, Send, Upload, X } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { useDraft } from "@/features/offline"
import { translate } from "@/features/offline/locale"
import { problemDetail } from "@/shared/api"
import { cn } from "@/shared/lib/utils"
import { useActor } from "@/shared/session"
import { Button, FieldError, Label, Textarea } from "@/shared/ui"
import { accessLost, send, type Scope } from "./model"

function watchConnection(change: () => void) {
  window.addEventListener("online", change)
  window.addEventListener("offline", change)
  return () => {
    window.removeEventListener("online", change)
    window.removeEventListener("offline", change)
  }
}

export function ComposerControls({
  ref,
  id,
  kind,
  text,
  edit,
  blank,
  busy,
  disabled,
  action,
}: {
  ref?: Ref<HTMLTextAreaElement>
  id: string
  kind: Scope["kind"]
  text: string
  edit: (value: string) => void
  blank: boolean
  busy: boolean
  disabled: boolean
  action: string
}) {
  const t = useTranslations("materials")
  const chat = kind === "chat"
  const docs = kind === "documents"
  return (
    <>
      {!docs && (
        <Textarea
          ref={ref}
          id={id}
          required={!chat}
          aria-invalid={blank}
          aria-describedby={blank ? `${id}-error` : undefined}
          aria-label={chat ? t("message") : undefined}
          placeholder={chat ? t("message") : undefined}
          rows={chat ? 1 : 3}
          className={
            chat
              ? "field-sizing-content max-h-[min(9rem,20cqh)] min-h-11 flex-1 resize-none rounded-3xl bg-muted/60 px-4 py-2.5 leading-5"
              : "min-h-24"
          }
          value={text}
          enterKeyHint={chat ? "send" : undefined}
          onChange={(event) => edit(event.target.value)}
          maxLength={8000}
          autoComplete="off"
          spellCheck={false}
          readOnly={chat && busy}
          disabled={!chat && busy}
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
        className={cn(
          "ml-auto",
          chat &&
            "rounded-full disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100 disabled:inset-ring-0",
        )}
        size={chat ? "icon" : "default"}
        aria-label={action}
        title={action}
        disabled={disabled}
      >
        {busy ? (
          <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
        ) : docs ? (
          <Upload aria-hidden="true" />
        ) : (
          <Send className={chat ? "size-5" : undefined} aria-hidden="true" />
        )}
        {!chat && action}
      </Button>
    </>
  )
}

export const Composer = memo(function Composer({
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
  const common = useTranslations("common")
  const locale = useLocale()
  const actor = useActor()
  const client = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const message = useRef<HTMLTextAreaElement>(null)
  const online = useSyncExternalStore(
    watchConnection,
    () => navigator.onLine,
    () => true,
  )
  const chat = scope.kind === "chat"
  const textId = useId()
  const key = scope.clientId ?? ""
  const { draft, persist, trackDraft } = useDraft(actor, scope.caseId, scope.clientId)
  const [edited, setEdited] = useState(() => (chat ? drafts.get(key) : undefined))
  const text = edited ?? (chat ? draft : undefined) ?? ""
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
  const blankNote = scope.kind === "notes" && edited !== undefined && !valid
  const needsNetwork = !chat || !!file
  const blocked = busy || !valid || keys.isError || (!online && needsNetwork)
  const offlineHint = chat ? t("onlineOnly") : docs ? t("filesOnline") : t("notesOnline")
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
    if (blocked || !keys.data || (needsNetwork && !navigator.onLine)) return
    setError("")
    if (chat) message.current?.focus({ preventScroll: true })
    setBusy(true)
    const unchanged = trackDraft()
    try {
      const state = await send(actor.id, scope, text.trim(), file, keys.data)
      if (!chat) setEdited(undefined)
      else if (unchanged() && (drafts.get(key) ?? draft) === text) edit("")
      setFile(null)
      if (state === "sent") {
        void client.invalidateQueries({ queryKey: ["materials", scope.caseId] })
        if (!chat) toast.success(t("saved"))
      } else {
        toast.success(translate(locale)("queued"))
      }
    } catch (reason) {
      if (accessLost(reason)) {
        onDenied(reason)
      } else {
        const changed = reason instanceof Error && reason.message === "recipients_changed"
        if (changed) void keys.refetch()
        const message = problemDetail(reason, t(changed ? "changed" : "sendError"))
        setError(message)
        toast.error(message)
      }
    } finally {
      setBusy(false)
    }
  }

  if (accessLost(keys.error)) return null
  return (
    <form
      onSubmit={submit}
      data-unsent={busy || !!text || !!file || undefined}
      className={cn(
        "space-y-2 bg-card",
        chat
          ? "max-h-[max(3.75rem,55%)] overflow-y-auto overscroll-contain p-2 md:px-4 md:py-3"
          : "p-3 sm:p-4",
      )}
    >
      {!online && (
        <output className="block text-sm text-muted-foreground">
          {offlineHint}
          {chat && file && ` ${t("removeOffline")}`}
        </output>
      )}
      {file && (
        <div className="flex items-center gap-2 rounded-xl bg-muted py-1 pr-1 pl-3 text-sm">
          <FileText className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <output className="min-w-0 flex-1">
            <span className="block truncate font-medium" title={file.name}>
              {file.name}
            </span>
            <span className="block text-xs text-muted-foreground">
              {t("size", { kb: Math.ceil(file.size / 1024) })}
            </span>
          </output>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t("remove")}
            disabled={busy}
            onClick={() => {
              setFile(null)
              setError("")
              if (chat) message.current?.focus({ preventScroll: true })
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      )}
      {scope.kind === "notes" && (
        <Label data-required htmlFor={textId}>
          {t("note")}
        </Label>
      )}
      <div className={cn("flex items-end", chat ? "gap-1 sm:gap-2" : "flex-wrap gap-2")}>
        {scope.kind !== "notes" && (
          <>
            <input
              type="file"
              ref={input}
              hidden
              disabled={busy || !online}
              onChange={(event) => {
                const selected = event.target.files?.[0]
                event.target.value = ""
                if (!selected || !navigator.onLine) return
                const tooBig = selected.size > maxFileBytes
                setError(tooBig ? limit : "")
                setFile(tooBig ? null : selected)
              }}
            />
            <Button
              type="button"
              variant={docs ? "outline" : "ghost"}
              size={docs ? "default" : "icon"}
              className={chat ? "rounded-full" : undefined}
              aria-label={t("attach")}
              title={online ? `${t("attach")} · ${limit}` : offlineHint}
              disabled={busy || !online}
              onClick={() => {
                if (navigator.onLine) input.current?.click()
              }}
            >
              <Paperclip className={chat ? "size-5" : undefined} aria-hidden="true" />
              {docs && t("attach")}
            </Button>
          </>
        )}
        <ComposerControls
          ref={message}
          id={textId}
          kind={scope.kind}
          text={text}
          edit={edit}
          blank={blankNote}
          busy={busy}
          disabled={blocked || !keys.data}
          action={action}
        />
      </div>
      {docs && <p className="text-sm text-muted-foreground">{limit}</p>}
      <FieldError id={`${textId}-error`}>{blankNote && common("required")}</FieldError>
      {busy && (
        <output className={chat ? "sr-only" : "block text-sm text-muted-foreground"}>
          {t("sending")}
        </output>
      )}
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
})

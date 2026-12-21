"use client"

import { useRef, useState } from "react"
import { ArrowUpRight, LockKeyhole } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { dateTime, translate, type Reader } from "@/features/offline/reader"
import { cn } from "@/shared/lib/utils"
import { Card, FieldError, SelectField, SelectTrigger, SelectValue } from "@/shared/ui"
import { ChatBack, ComposerControls, MessageScroller } from "@/widgets/materials"
import { ChatList, useChatLayout } from "../materials"

type Props = {
  reader: Reader
  enqueue: (caseId: string, clientId: string | undefined, text: string) => Promise<void>
  caseId?: string
  clientId?: string
  drafts: Map<string, Draft>
  update: (key: string, value: Draft, previous?: Draft) => void
}

export type Draft = { text: string; status?: "working" | "queued" | "notSaved" }

function Thread({
  card,
  reader,
  enqueue,
  clientId,
  drafts,
  update,
}: Props & {
  card: Reader["data"]["cards"][number]
}) {
  const locale = useLocale()
  const t = translate(locale)
  const materials = useTranslations("materials")
  const viewport = useRef<HTMLElement>(null)
  const message = useRef<HTMLTextAreaElement>(null)
  const dialogs = card.dialogs ?? []
  const [selected, setSelected] = useState(
    clientId ?? (dialogs.length === 1 ? dialogs[0].clientId : undefined),
  )
  const dialog = dialogs.find((item) => item.clientId === selected)
  const key = JSON.stringify([card.id, selected])
  const edited = drafts.get(key)
  const status = edited?.status
  const busy = status === "working"
  const text = edited?.text ?? dialog?.draft ?? ""
  const blank = !!edited && !text.trim() && status !== "queued"
  const messages = card.messages.filter((item) => dialog && item.clientId === (dialog.clientId ?? null))
  const legacy = card.legacyMessages || card.messages.some((item) => item.clientId === undefined)
  const id = `message-${card.id}`
  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden p-0 max-md:rounded-none max-md:border-0 max-md:shadow-none">
      <div
        data-chat-header
        className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-1 border-b p-2 md:flex md:gap-3 md:px-4 md:py-3"
      >
        <ChatBack />
        <div
          data-chat-details
          className="contents min-w-0 flex-1 items-center justify-between gap-2 md:flex"
        >
          <div className="min-w-0">
            <a
              data-chat-case
              href={`/cases/${encodeURIComponent(card.id)}`}
              aria-label={`${materials("openCase")} № ${card.number}`}
              className="flex items-center gap-1 font-heading text-lg leading-6 font-semibold text-primary hover:underline"
            >
              <span className="truncate">№ {card.number}</span>
              <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
            </a>
            <p className="flex items-center gap-1 text-xs text-success">
              <LockKeyhole className="size-3.5 shrink-0" aria-hidden="true" />
              {materials("confidential")}
            </p>
          </div>
          <SelectField
            items={dialogs.map((item) => {
              const label =
                card.role === "client"
                  ? t("lawyers")
                  : item.clientId
                    ? t("shared", { name: item.name ?? "" })
                    : t("internal")
              const draft = drafts.get(JSON.stringify([card.id, item.clientId]))?.text ?? item.draft
              return {
                value: item.clientId ?? "internal",
                label: draft ? `${label} · ${t("draft")}` : label,
              }
            })}
            disabled={busy || (dialogs.length === 1 && !!dialog)}
            value={dialog ? (dialog.clientId ?? "internal") : null}
            onValueChange={(value) => setSelected(value === "internal" ? undefined : value)}
          >
            <SelectTrigger
              aria-label={t("dialog")}
              className="col-span-full row-start-2 text-sm md:max-w-72 md:flex-1 md:basis-44"
            >
              <SelectValue placeholder={t("choose")} />
            </SelectTrigger>
          </SelectField>
        </div>
      </div>
      {!dialog ? (
        <p role="alert" className="p-4">
          {materials("unavailable")}
        </p>
      ) : (
        <>
          <MessageScroller key={selected ?? "internal"} viewport={viewport} rows={card.messages}>
            {legacy && <p className="text-sm text-muted-foreground">{t("legacyMessages")}</p>}
            {!legacy && !messages.length && (
              <p className="grid min-h-full place-items-center text-center font-semibold text-primary">
                {materials("empty.chat")}
              </p>
            )}
            {messages.map((item, index) => (
              <article
                key={`${item.at}-${index}`}
                className="mt-3 w-fit max-w-[90%] rounded-2xl rounded-bl-sm bg-card px-3 py-2 wrap-anywhere shadow-card sm:max-w-[min(78%,42rem)] sm:px-3.5"
              >
                <strong className="text-sm font-semibold text-primary">{item.author}</strong>
                <p className="whitespace-pre-wrap">{item.text}</p>
                <time
                  dateTime={item.at}
                  className="mt-0.5 block text-right text-xs tabular-nums text-muted-foreground"
                >
                  {dateTime(locale, item.at)}
                </time>
              </article>
            ))}
          </MessageScroller>
          <form
            className="flex max-h-[max(3.75rem,55%)] flex-col gap-2 overflow-y-auto overscroll-contain bg-card p-2 md:px-4 md:py-3"
            onSubmit={async (event) => {
              event.preventDefault()
              if (busy || !text.trim()) return
              message.current?.focus({ preventScroll: true })
              update(key, { text, status: "working" })
              try {
                await enqueue(card.id, selected, text)
                update(key, { text: "", status: "queued" })
              } catch {
                update(key, { text, status: "notSaved" })
              }
            }}
          >
            <p className="text-xs text-muted-foreground">{t("signing")}</p>
            <div className="flex items-end gap-1 sm:gap-2">
              <ComposerControls
                ref={message}
                id={id}
                kind="chat"
                text={text}
                blank={blank}
                busy={busy}
                disabled={busy || !text.trim()}
                action={t("enqueue")}
                edit={(value) => {
                  const draft = { text: value }
                  update(key, draft)
                  void reader
                    .draft(card.id, selected, value)
                    .catch(() => update(key, { text: value, status: "notSaved" }, draft))
                }}
              />
            </div>
            <FieldError id={`${id}-error`}>{blank && t("enterText")}</FieldError>
            <output className="text-sm empty:hidden">{status && t(status)}</output>
          </form>
        </>
      )}
    </Card>
  )
}

export function OfflineChats({ reader, enqueue, caseId, clientId, drafts, update }: Props) {
  const t = useTranslations("materials")
  const offline = translate(useLocale())
  const listOnly = useChatLayout(true, caseId)
  const items = reader.data.cards.filter((card) => card.dialogs?.length)
  const selected = caseId ? items.find((card) => card.id === caseId) : listOnly ? undefined : items[0]
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <h1 className={cn("text-2xl font-bold text-primary sm:text-3xl", caseId && "max-md:sr-only")}>
        {t("title.chat")}
      </h1>
      <div
        className={cn(
          "grid min-h-0 flex-1 grid-cols-1 grid-rows-1 overflow-hidden",
          items.length > 0 && "md:grid-cols-[clamp(28%,14rem,40%)_minmax(0,1fr)] md:gap-4",
        )}
      >
        {items.length > 0 && <ChatList items={items} selectedId={caseId || selected?.id} />}
        {listOnly && items.length > 0 ? null : selected ? (
          <Thread
            key={JSON.stringify([selected.id, clientId])}
            card={selected}
            clientId={clientId}
            reader={reader}
            enqueue={enqueue}
            drafts={drafts}
            update={update}
          />
        ) : (
          <Card className="overflow-y-auto">
            {caseId && <ChatBack />}
            <p>{caseId ? t("loadError") : offline("noChats")}</p>
          </Card>
        )}
      </div>
    </div>
  )
}

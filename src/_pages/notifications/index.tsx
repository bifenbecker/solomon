"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  Clock3,
  FileText,
  FolderSync,
  LockKeyhole,
  MessageCircle,
  MonitorSmartphone,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { PushSettings } from "@/features/push"
import { api } from "@/shared/api"
import { useActor } from "@/shared/session"
import { Badge, Button, Card, ListSkeleton } from "@/shared/ui"

const icons = {
  invite: UserPlus,
  approved: UserCheck,
  revoked: UserX,
  registry: FolderSync,
  message: MessageCircle,
  document: FileText,
  device: MonitorSmartphone,
  mcp: LockKeyhole,
  reminder: Clock3,
  other: Bell,
  request: UserPlus,
  rejected: UserX,
  transfer: UserCheck,
  devices: MonitorSmartphone,
  deviceAdded: MonitorSmartphone,
  deviceRemoved: MonitorSmartphone,
  resetRequested: LockKeyhole,
  resetCancelled: LockKeyhole,
  reapproval: UserPlus,
  requestClosed: CheckCheck,
  registryClosed: CheckCheck,
  registry_update: FolderSync,
  registry_ambiguous: FolderSync,
  registry_unmatched: FolderSync,
}
type Notice = {
  id: string
  kind: string
  detail: string | null
  href: string
  urgent: boolean
  createdAt: string
  readAt: string | null
  startsAt: string | null
  minutesBefore: number | null
  eventKind: "hearing" | "deadline" | "personal" | null
}
type Inbox = { items: Notice[]; nextCursor: string | null; unread: number }

export function NotificationsPage() {
  const t = useTranslations("calendar")
  const locale = useLocale()
  const actor = useActor()
  const client = useQueryClient()
  const [unread, setUnread] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const pendingFocus = useRef<{ button: HTMLButtonElement; index: number } | null>(null)
  const inbox = useInfiniteQuery({
    queryKey: ["notifications", actor.id, "inbox", unread],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams()
      if (pageParam) params.set("cursor", pageParam)
      if (unread) params.set("unread", "1")
      return api<Inbox>(`/api/notifications?${params}`, { signal })
    },
    getNextPageParam: (page) => page.nextCursor,
  })
  const mark = useMutation({
    mutationFn: (id: string | null) =>
      api("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : { all: true }),
        keepalive: true,
      }),
    onSuccess: (_data, id) => {
      if (id) toast.dismiss(`mark-read:${id}`)
      return client.invalidateQueries({ queryKey: ["notifications"] })
    },
    onError: (_error, id) => {
      if (id)
        toast.error(t("markError"), {
          id: `mark-read:${id}`,
          action: { label: t("retry"), onClick: () => mark.mutate(id) },
        })
      else toast.error(t("markError"))
    },
  })
  function markRead(button: HTMLButtonElement, id: string | null) {
    if (document.activeElement === button) {
      const buttons = Array.from(list.current?.querySelectorAll("button") ?? [])
      pendingFocus.current = { button, index: buttons.indexOf(button) }
    }
    mark.mutate(id)
  }
  useLayoutEffect(() => {
    if (mark.isPending || !pendingFocus.current) return
    const { button, index } = pendingFocus.current
    pendingFocus.current = null
    if (document.activeElement !== document.body && document.activeElement !== button) return
    const target =
      button.isConnected && !button.disabled
        ? button
        : (list.current?.querySelectorAll("button")[index] ?? heading.current)
    target?.focus()
  }, [mark.isPending, inbox.data])
  const items = inbox.data?.pages.flatMap((page) => page.items) ?? []
  const count = inbox.data?.pages[0]?.unread ?? 0
  const formatter = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Kyiv",
  })
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 ref={heading} tabIndex={-1} className="font-heading text-3xl font-semibold text-primary">
          {t("notifications")}
        </h1>
        <Button
          variant="outline"
          disabled={!count || mark.isPending}
          onClick={(event) => markRead(event.currentTarget, null)}
        >
          <CheckCheck aria-hidden="true" />
          {t("readAll")}
        </Button>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="p-0">
          <div className="flex flex-wrap gap-1 border-b p-2">
            {[false, true].map((value) => (
              <Button
                key={String(value)}
                variant={unread === value ? "secondary" : "ghost"}
                aria-pressed={unread === value}
                onClick={() => setUnread(value)}
              >
                {value ? t("unread", { count }) : t("all")}
              </Button>
            ))}
          </div>
          {inbox.isPending ? (
            <ListSkeleton variant="notifications" />
          ) : inbox.isError && !inbox.isFetchNextPageError ? (
            <div role="alert" className="space-y-3 p-4">
              <p>{t("loadError")}</p>
              <Button variant="outline" onClick={() => inbox.refetch()}>
                {t("retry")}
              </Button>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center text-muted-foreground">
              <BellRing className="size-8" aria-hidden="true" />
              <p>{t(unread ? "allRead" : "noNotifications")}</p>
            </div>
          ) : (
            <ul ref={list} className="divide-y">
              {items.map((item) => {
                const label =
                  item.kind === "message" && item.href.startsWith("/documents?")
                    ? "document"
                    : (item.detail ?? item.kind)
                const kind = Object.hasOwn(icons, label) ? (label as keyof typeof icons) : "other"
                const Icon = icons[kind]
                const title =
                  item.eventKind && item.startsAt
                    ? `${t(item.eventKind)} · ${formatter.format(new Date(item.startsAt))}`
                    : t(`notice.${kind}`)
                const createdAt = formatter.format(new Date(item.createdAt))
                const NoticeLink = item.href === "/devices" ? "a" : Link
                return (
                  <li key={item.id} className="flex items-center gap-1 px-2">
                    <NoticeLink
                      href={item.href}
                      onClick={() => {
                        if (!item.readAt) mark.mutate(item.id)
                      }}
                      className="flex min-w-0 flex-1 items-start gap-3 rounded-lg px-2 py-4 hover:bg-muted"
                    >
                      <Icon
                        className={`mt-0.5 size-5 shrink-0 ${item.readAt ? "text-muted-foreground" : "text-primary"}`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1">
                        <p
                          className={`wrap-anywhere ${item.readAt ? "text-foreground" : "font-semibold text-primary"}`}
                        >
                          {title}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <time className="text-sm text-muted-foreground" dateTime={item.createdAt}>
                            {createdAt}
                          </time>
                          {item.minutesBefore !== null && (
                            <Badge variant="secondary">{t(`before${item.minutesBefore}`)}</Badge>
                          )}
                          {!item.readAt && <Badge variant="success">{t("new")}</Badge>}
                          {item.urgent && <Badge variant="warning">{t("urgent")}</Badge>}
                        </div>
                      </div>
                    </NoticeLink>
                    {!item.readAt && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`${t("markRead")}: ${title}, ${createdAt}`}
                        disabled={mark.isPending}
                        onClick={(event) => markRead(event.currentTarget, item.id)}
                      >
                        <Check aria-hidden="true" />
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {inbox.hasNextPage && (
            <div className="border-t p-3 text-center">
              <Button
                disabled={inbox.isFetchingNextPage}
                variant="outline"
                onClick={() => inbox.fetchNextPage()}
              >
                {t(inbox.isFetchNextPageError ? "retry" : "more")}
              </Button>
            </div>
          )}
        </Card>
        <PushSettings />
      </div>
    </div>
  )
}

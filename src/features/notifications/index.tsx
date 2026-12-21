"use client"

import { useQuery } from "@tanstack/react-query"
import { Bell } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useTranslations } from "next-intl"
import { api } from "@/shared/api"
import { useActor } from "@/shared/session"
import { buttonVariants } from "@/shared/ui/button"

export function useUnreadCount() {
  const { id } = useActor()
  const { data } = useQuery({
    queryKey: ["notifications", id, "unread"],
    queryFn: ({ signal }) => api<{ unread: number }>("/api/notifications/unread", { signal }),
    refetchOnWindowFocus: true,
  })
  return data?.unread ?? 0
}

export function UnreadBadge({ count }: { count: number }) {
  if (!count) return null
  return (
    <span
      aria-hidden="true"
      className="absolute -top-2 -right-2 min-w-4 rounded-full bg-destructive px-1 text-center text-[0.625rem] leading-4 font-bold text-destructive-foreground tabular-nums ring-1 ring-card"
    >
      {count > 99 ? "99+" : count}
    </span>
  )
}

export function MobileNotificationsLink() {
  const t = useTranslations("shell")
  const count = useUnreadCount()
  const active = usePathname() === "/notifications"
  return (
    <Link
      href="/notifications"
      aria-label={count ? t("notificationsUnread", { count }) : t("notifications")}
      aria-current={active ? "page" : undefined}
      className={buttonVariants({
        variant: "ghost",
        size: "icon",
        className: "aria-[current=page]:bg-secondary md:hidden",
      })}
    >
      <span className="relative">
        <Bell className="size-5" aria-hidden="true" />
        <UnreadBadge count={count} />
      </span>
    </Link>
  )
}

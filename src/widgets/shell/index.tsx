"use client"

import { useLayoutEffect, useState, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  Bell,
  BriefcaseBusiness,
  CalendarDays,
  Ellipsis,
  Files,
  Landmark,
  LayoutDashboard,
  MessagesSquare,
  MonitorSmartphone,
  PanelLeftOpen,
  Plug,
  Settings,
} from "lucide-react"
import { api } from "@/shared/api"
import { cn } from "@/shared/lib/utils"
import { useActor } from "@/shared/session"
import {
  Brand,
  Button,
  buttonVariants,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/shared/ui"

const icons = {
  today: LayoutDashboard,
  cases: BriefcaseBusiness,
  chats: MessagesSquare,
  calendar: CalendarDays,
  documents: Files,
  notifications: Bell,
  registry: Landmark,
  mcp: Plug,
  devices: MonitorSmartphone,
  settings: Settings,
}

type Destination = keyof typeof icons
const lawyerTabs = ["today", "cases", "chats", "calendar"] as const
const clientTabs = ["cases", "chats", "documents"] as const
const services = ["registry", "mcp", "devices"] as const
const more = ["documents", ...services, "settings"] as const
const lawyerLinks = [...lawyerTabs, "documents", "notifications"] as const
const clientLinks = [...clientTabs, "notifications"] as const

function href(key: Destination) {
  return key === "today" ? "/" : `/${key}`
}

function current(path: string, key: Destination) {
  return path === href(key) || path.startsWith(`${href(key)}/`)
}

const tabStyle =
  "flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1 font-heading text-xs font-medium text-muted-foreground transition-colors hover:bg-muted focus-visible:-outline-offset-2"
const selectedTab =
  "relative bg-secondary font-bold text-primary before:absolute before:top-0 before:h-0.5 before:w-6 before:rounded-full before:bg-primary hover:bg-secondary"

function UnreadDot() {
  return (
    <span
      aria-hidden="true"
      className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-destructive ring-2 ring-card"
    />
  )
}

function Links({
  items,
  layout,
  hasUnread,
  onSelect,
}: {
  items: readonly Destination[]
  layout: "sidebar" | "panel" | "tabs"
  hasUnread?: boolean
  onSelect?: () => void
}) {
  const path = usePathname()
  const t = useTranslations("shell")
  return items.map((key) => {
    const Icon = icons[key]
    const DestinationLink = key === "devices" ? "a" : Link
    const active = current(path, key)
    const unread = key === "notifications" && hasUnread
    const label = unread ? t("notificationsUnread") : t(key)
    return (
      <DestinationLink
        key={key}
        onClick={onSelect}
        href={href(key)}
        aria-current={active ? "page" : undefined}
        aria-label={unread ? label : undefined}
        title={layout === "sidebar" ? label : undefined}
        className={
          layout === "tabs"
            ? cn(tabStyle, active && selectedTab)
            : cn(
                "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-[0.9375rem] font-medium transition-colors",
                layout === "sidebar" && "max-lg:justify-center",
                active
                  ? "bg-primary font-semibold text-primary-foreground"
                  : "text-foreground hover:bg-muted hover:text-primary",
              )
        }
      >
        <span className="relative shrink-0">
          <Icon
            aria-hidden="true"
            className={cn(
              "size-5",
              layout === "tabs" ? "size-[1.375rem]" : active ? "text-accent" : "text-muted-foreground",
            )}
            strokeWidth={active ? 2.2 : 1.8}
          />
          {unread && <UnreadDot />}
        </span>
        <span className={cn("max-w-full wrap-anywhere", layout === "sidebar" && "max-lg:sr-only")}>
          {t(key)}
        </span>
      </DestinationLink>
    )
  })
}

function NavigationSheet({ tablet = false, hasUnread }: { tablet?: boolean; hasUnread?: boolean }) {
  const [open, setOpen] = useState(false)
  const t = useTranslations("shell")
  const { lawyer } = useActor()
  const path = usePathname()
  const items = tablet
    ? lawyer
      ? [...lawyerLinks, ...services, "settings" as const]
      : [...clientLinks, "settings" as const]
    : more
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {tablet ? (
        <SheetTrigger
          render={<Button variant="ghost" size="icon" />}
          className="self-center lg:hidden"
          aria-label={t("expand")}
        >
          <PanelLeftOpen className="size-5" aria-hidden="true" />
        </SheetTrigger>
      ) : (
        <SheetTrigger className={cn(tabStyle, more.some((key) => current(path, key)) && selectedTab)}>
          <Ellipsis className="size-[1.375rem]" aria-hidden="true" />
          {t("more")}
        </SheetTrigger>
      )}
      <SheetContent
        side={tablet ? "left" : "bottom"}
        aria-describedby={undefined}
        className={tablet ? "max-w-xs" : "gap-3 px-4"}
      >
        <SheetHeader>
          <SheetTitle>{tablet ? t("navigation") : t("more")}</SheetTitle>
        </SheetHeader>
        <nav aria-label={t("navigation")} className="grid gap-1">
          <Links items={items} layout="panel" hasUnread={hasUnread} onSelect={() => setOpen(false)} />
        </nav>
      </SheetContent>
    </Sheet>
  )
}

function Profile({ mobile = false }: { mobile?: boolean }) {
  const { name, lawyer } = useActor()
  const t = useTranslations("shell")
  const active = current(usePathname(), "settings")
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toUpperCase()
  return (
    <Link
      href="/settings"
      title={t("settings")}
      aria-label={`${initials} · ${name}, ${t("settings")}`}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-w-0 shrink-0 items-center justify-center gap-3 rounded-lg text-primary transition-colors hover:bg-muted",
        active && "bg-secondary",
        mobile ? "size-11" : "min-h-14 p-1 lg:px-2",
      )}
    >
      <span
        aria-hidden="true"
        className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
      >
        {initials}
      </span>
      {!mobile && (
        <>
          <span className="hidden min-w-0 flex-1 lg:block">
            <span className="block truncate text-sm font-semibold">{name}</span>
            <span className="block text-xs text-muted-foreground">
              {t(lawyer ? "lawyer" : "client")}
            </span>
          </span>
          <Settings
            aria-hidden="true"
            className="hidden size-5 shrink-0 text-muted-foreground lg:block"
          />
        </>
      )}
    </Link>
  )
}

const groupLabel =
  "mb-2 hidden px-3 text-[0.6875rem] font-semibold tracking-[0.1em] text-muted-foreground uppercase lg:block"

export function useChatViewport(view?: "list" | "thread") {
  useLayoutEffect(() => {
    if (!view) return
    const root = document.documentElement
    root.dataset.chatView = view
    const viewport = window.visualViewport
    function resize() {
      if (!viewport || viewport.scale !== 1) return
      root.style.setProperty("--chat-height", `${viewport.height}px`)
      root.style.setProperty("--chat-top", `${viewport.offsetTop}px`)
    }
    resize()
    viewport?.addEventListener("resize", resize)
    viewport?.addEventListener("scroll", resize)
    return () => {
      viewport?.removeEventListener("resize", resize)
      viewport?.removeEventListener("scroll", resize)
      delete root.dataset.chatView
      root.style.removeProperty("--chat-height")
      root.style.removeProperty("--chat-top")
    }
  }, [view])
}

export function Shell({ children }: { children: ReactNode }) {
  const { id, lawyer } = useActor()
  const { data: status } = useQuery({
    queryKey: ["notifications", id, "unread"],
    queryFn: ({ signal }) => api<{ unread: boolean }>("/api/notifications/unread", { signal }),
  })
  const t = useTranslations("shell")
  const path = usePathname()
  const home = lawyer ? "/" : "/cases"
  return (
    <div data-workspace className="min-h-dvh md:flex">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-primary font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:p-3"
      >
        {t("skip")}
      </a>
      <aside className="sticky top-0 hidden h-dvh w-20 shrink-0 flex-col gap-5 overflow-y-auto overscroll-contain border-r bg-card px-3 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] md:flex lg:w-64 lg:gap-8 lg:px-4 lg:pt-7 print:hidden">
        <Link
          href={home}
          aria-label="СОЛОМОН"
          className="flex min-h-11 items-center justify-center rounded-lg lg:justify-start lg:px-3"
        >
          <Brand className="max-lg:gap-0 max-lg:[&>span]:sr-only" />
        </Link>
        <NavigationSheet tablet hasUnread={status?.unread} />
        <nav aria-label={t("navigation")} className="flex flex-col gap-6">
          <div>
            <p className={groupLabel}>{t("workspace")}</p>
            <div className="grid gap-1">
              <Links
                items={lawyer ? lawyerLinks : clientLinks}
                layout="sidebar"
                hasUnread={status?.unread}
              />
            </div>
          </div>
          {lawyer && (
            <div className="border-t pt-5">
              <p className={groupLabel}>{t("services")}</p>
              <div className="grid gap-1">
                <Links items={services} layout="sidebar" />
              </div>
            </div>
          )}
        </nav>
        <div className="mt-auto border-t pt-3">
          <Profile />
        </div>
      </aside>
      <header className="flex items-center gap-1 border-b bg-card py-2 pr-3 pl-4 pt-[max(0.5rem,env(safe-area-inset-top))] md:hidden print:hidden">
        <Link href={home} className="mr-auto flex min-h-11 min-w-0 items-center rounded-lg">
          <Brand className="gap-2 text-xl [&>svg]:size-8" />
        </Link>
        <Link
          href="/notifications"
          aria-label={t(status?.unread ? "notificationsUnread" : "notifications")}
          aria-current={current(path, "notifications") ? "page" : undefined}
          className={buttonVariants({
            variant: "ghost",
            size: "icon",
            className: "aria-[current=page]:bg-secondary",
          })}
        >
          <span className="relative">
            <Bell className="size-5" aria-hidden="true" />
            {status?.unread && <UnreadDot />}
          </span>
        </Link>
        <Profile mobile />
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full min-w-0 max-w-[90rem] flex-1 px-4 pt-5 pb-[calc(var(--mobile-nav-height)+1.5rem)] focus:outline-none sm:px-6 sm:pt-6 md:pb-10 lg:p-8 xl:px-10 print:p-0"
      >
        {children}
      </main>
      <nav
        data-mobile-nav
        aria-label={t("navigation")}
        className="fixed inset-x-0 bottom-0 z-30 grid min-h-(--mobile-nav-height) auto-cols-fr grid-flow-col gap-0.5 border-t bg-card px-1 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+0.375rem)] md:hidden print:hidden"
      >
        <Links items={lawyer ? lawyerTabs : clientTabs} layout="tabs" />
        {lawyer && <NavigationSheet />}
      </nav>
    </div>
  )
}

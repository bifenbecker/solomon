"use client"

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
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
import { MobileNotificationsLink, UnreadBadge, useUnreadCount } from "@/features/notifications"
import { cn } from "@/shared/lib/utils"
import { useActor } from "@/shared/session"
import { Brand, Button, Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/shared/ui"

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
  "flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 px-0.5 py-1 font-heading text-xs font-medium text-muted-foreground transition-colors focus-visible:-outline-offset-2"
const selectedTab =
  "relative font-bold text-primary before:absolute before:top-0 before:h-0.5 before:w-6 before:rounded-full before:bg-current"

function Links({
  items,
  layout,
  unreadCount = 0,
  onSelect,
}: {
  items: readonly Destination[]
  layout: "sidebar" | "panel" | "tabs"
  unreadCount?: number
  onSelect?: () => void
}) {
  const path = usePathname()
  const t = useTranslations("shell")
  return items.map((key) => {
    const Icon = icons[key]
    const DestinationLink = key === "devices" ? "a" : Link
    const active = current(path, key)
    const count = key === "notifications" ? unreadCount : 0
    const label = count ? t("notificationsUnread", { count }) : t(key)
    return (
      <DestinationLink
        key={key}
        onClick={onSelect}
        href={href(key)}
        aria-current={active ? "page" : undefined}
        aria-label={count ? label : undefined}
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
          <UnreadBadge count={count} />
        </span>
        <span
          className={cn(
            "max-w-full wrap-anywhere",
            layout === "sidebar" && "max-lg:sr-only",
            layout === "tabs" && "@max-3xs:sr-only",
          )}
        >
          {t(key)}
        </span>
      </DestinationLink>
    )
  })
}

function NavigationSheet({
  lawyer,
  tablet = false,
  unreadCount,
}: {
  lawyer: boolean
  tablet?: boolean
  unreadCount?: number
}) {
  const [open, setOpen] = useState(false)
  const t = useTranslations("shell")
  const path = usePathname()
  const items = tablet
    ? lawyer
      ? [...lawyerLinks, ...services, "settings" as const]
      : [...clientLinks, "settings" as const]
    : more
  const active = more.some((key) => current(path, key))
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
        <SheetTrigger
          aria-current={active ? "true" : undefined}
          className={cn(tabStyle, active && selectedTab)}
        >
          <Ellipsis className="size-[1.375rem]" aria-hidden="true" />
          <span className="@max-3xs:sr-only">{t("more")}</span>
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
          <Links
            items={items}
            layout="panel"
            unreadCount={unreadCount}
            onSelect={() => setOpen(false)}
          />
        </nav>
      </SheetContent>
    </Sheet>
  )
}

export function MobileNavigation({ lawyer }: { lawyer: boolean }) {
  const t = useTranslations("shell")
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const root = document.documentElement
    const { style } = root
    let top = 0
    const reset = () => {
      top = 0
      style.removeProperty("--workspace-height")
      style.removeProperty("--workspace-top")
      style.removeProperty("--workspace-overscroll")
    }
    const resize = () => {
      const { scale, height, offsetTop } = viewport
      if (scale !== 1 || height <= 0) return reset()
      // iOS reports overscroll as a viewport offset too. Only text input can
      // move the workspace down; after blur, follow the keyboard back up.
      const pan = Math.max(0, Math.min(offsetTop, root.clientHeight - height))
      top = document.activeElement?.matches(":read-write") ? pan : Math.min(top, pan)
      style.setProperty("--workspace-height", `${height}px`)
      style.setProperty("--workspace-top", `${top}px`)
      // When zoomed, the browser needs scroll chaining to pan to the navigation.
      style.setProperty("--workspace-overscroll", "contain")
    }
    resize()
    const controller = new AbortController()
    const options = { signal: controller.signal }
    viewport.addEventListener("resize", resize, options)
    viewport.addEventListener("scroll", resize, options)
    window.addEventListener("resize", resize, options)
    document.addEventListener("focusin", resize, options)
    return () => {
      controller.abort()
      reset()
    }
  }, [])
  return (
    <nav
      data-mobile-nav
      aria-label={t("navigation")}
      className="@container grid min-h-(--mobile-nav-height) shrink-0 auto-cols-fr grid-flow-col gap-0.5 border-t bg-card px-1 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+0.375rem)] md:hidden print:hidden"
    >
      <Links items={lawyer ? lawyerTabs : clientTabs} layout="tabs" />
      {lawyer && <NavigationSheet lawyer={lawyer} />}
    </nav>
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
    return () => {
      delete root.dataset.chatView
    }
  }, [view])
}

export function Shell({ children }: { children: ReactNode }) {
  const { lawyer } = useActor()
  const unreadCount = useUnreadCount()
  const t = useTranslations("shell")
  const home = lawyer ? "/" : "/cases"
  const path = usePathname()
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!location.hash) scroll.current?.scrollTo(0, 0)
  }, [path])
  return (
    <div data-workspace className="min-h-dvh md:flex">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-primary font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:p-3"
      >
        {t("skip")}
      </a>
      <aside className="sticky top-0 hidden h-dvh w-20 shrink-0 flex-col gap-5 overflow-y-auto overscroll-contain border-r bg-card px-3 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] md:flex lg:w-[min(25%,var(--container-3xs))] lg:gap-8 lg:px-4 lg:pt-7 print:hidden">
        <Link
          href={home}
          aria-label="СОЛОМОН"
          className="flex min-h-11 items-center justify-center rounded-lg lg:justify-start lg:px-3"
        >
          <Brand className="max-lg:gap-0 max-lg:[&>span]:sr-only" />
        </Link>
        <NavigationSheet lawyer={lawyer} tablet unreadCount={unreadCount} />
        <nav aria-label={t("navigation")} className="flex flex-col gap-6">
          <div>
            <p className={groupLabel}>{t("workspace")}</p>
            <div className="grid gap-1">
              <Links
                items={lawyer ? lawyerLinks : clientLinks}
                layout="sidebar"
                unreadCount={unreadCount}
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
      <div ref={scroll} data-workspace-scroll className="contents">
        <header className="flex items-center gap-1 border-b bg-card py-2 pr-3 pl-4 pt-[max(0.5rem,env(safe-area-inset-top))] md:hidden print:hidden">
          <Link href={home} className="mr-auto flex min-h-11 min-w-0 items-center rounded-lg">
            <Brand className="gap-2 text-xl [&>svg]:size-8" />
          </Link>
          <MobileNotificationsLink />
          <Profile mobile />
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full min-w-0 max-w-[90rem] flex-1 px-[min(5%,1rem)] pt-5 pb-6 focus:outline-none sm:px-[min(5%,1.5rem)] sm:pt-6 md:pb-10 lg:p-[min(4%,2rem)] xl:px-10 print:p-0"
        >
          {children}
        </main>
      </div>
      <MobileNavigation lawyer={lawyer} />
    </div>
  )
}

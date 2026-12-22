"use client"

import { useState, useRef } from "react"
import { Menu } from "@base-ui/react/menu"
import Link from "next/link"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  Archive,
  ArchiveRestore,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  PencilLine,
  Share2,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"
import {
  Badge,
  Button,
  buttonVariants,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
} from "@/shared/ui"
import { cn } from "@/shared/lib/utils"
import type { CaseItem } from "@/entities/case"
import { publicCaseFields } from "@/entities/case/public-fields"
import { CaseConfirmation, useCase, useChangeCase } from "@/features/cases"
import { BackLink, CaseEvents, CaseLoading, CaseMembers, CaseOverview, LoadError } from "@/widgets/cases"
import { useChatViewport } from "@/widgets/shell"

const Materials = dynamic(() => import("@/widgets/materials").then((mod) => mod.Materials), {
  loading: CaseLoading,
})
const HistoryShare = dynamic(() => import("@/widgets/materials").then((mod) => mod.HistoryShare))
const menuItem =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 outline-none data-highlighted:bg-secondary [&_svg]:size-4"

function CaseHeader({ item }: { item: CaseItem }) {
  const t = useTranslations("cases")
  const router = useRouter()
  const [manual, setManual] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const edit = `/cases/${item.id}/edit`
  const title = `${t("case")} № ${item.number}`
  const [action, setAction] = useState<"trash" | "archive" | "unarchive">()
  const change = useChangeCase(item.id)
  function choose(next: typeof action) {
    change.reset()
    setAction(next)
  }
  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(item.number)
      toast.success(t("cardUi.copied"))
    } catch {
      setManual(true)
    }
  }
  async function shareNumber() {
    if (navigator.share) {
      try {
        await navigator.share({ text: title })
        return
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return
      }
    }
    await copyNumber()
  }
  function exportCase() {
    const text = [title, ...publicCaseFields(item).map((key) => `${t(key)}: ${item[key]}`)].join("\n")
    const link = document.createElement("a")
    link.download = `${t("case")}-${item.number.replaceAll("/", "-")}.txt`
    link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <header className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <BackLink />
        <div className="flex items-center gap-2">
          {item.role !== "client" && (
            <Link className={cn(buttonVariants({ variant: "ghost" }), "max-md:hidden")} href={edit}>
              <PencilLine />
              {t("edit")}
            </Link>
          )}
          <Menu.Root>
            <Menu.Trigger render={<Button variant="ghost" size="icon" />} aria-label={t("manage")}>
              <Ellipsis className="size-5" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner align="end" sideOffset={4} className="z-50">
                <Menu.Popup className="max-h-(--available-height) w-[min(16rem,90vw)] overflow-y-auto rounded-xl border bg-popover p-1.5 text-sm font-medium text-primary shadow-panel">
                  {item.role !== "client" && (
                    <Menu.LinkItem
                      render={<Link href={edit} />}
                      closeOnClick
                      className={cn(menuItem, "md:hidden")}
                    >
                      <PencilLine />
                      {t("edit")}
                    </Menu.LinkItem>
                  )}
                  <Menu.Item className={menuItem} onClick={shareNumber}>
                    <Share2 />
                    {t("cardUi.share")}
                  </Menu.Item>
                  <Menu.Item className={menuItem} onClick={exportCase}>
                    <Download />
                    {t("cardUi.export")}
                  </Menu.Item>
                  {item.role === "lead" && (
                    <>
                      <Menu.Item
                        className={menuItem}
                        onClick={() => choose(item.archivedAt ? "unarchive" : "archive")}
                      >
                        {item.archivedAt ? <ArchiveRestore /> : <Archive />}
                        {t(item.archivedAt ? "action.unarchive" : "action.archive")}
                      </Menu.Item>
                      <Menu.Separator className="my-1 border-t" />
                      <Menu.Item
                        className={cn(menuItem, "text-destructive")}
                        onClick={() => choose("trash")}
                      >
                        <Trash2 />
                        {t("action.trash")}
                      </Menu.Item>
                    </>
                  )}
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        </div>
      </div>
      <CaseHeading item={item} onCopy={copyNumber} />
      <Dialog open={manual} onOpenChange={setManual}>
        <DialogContent initialFocus={input}>
          <DialogHeader>
            <DialogTitle>{t("cardUi.manual")}</DialogTitle>
          </DialogHeader>
          <Input
            ref={input}
            readOnly
            aria-label={t("number")}
            value={item.number}
            onFocus={(event) => event.currentTarget.select()}
          />
        </DialogContent>
      </Dialog>
      {item.role === "lead" && action && (
        <CaseConfirmation
          title={t(`action.${action}`)}
          description={t(`confirm.${action}`, { number: item.number })}
          busy={change.isPending}
          error={change.isError ? t("actionError") : undefined}
          destructive={action === "trash"}
          onClose={() => setAction(undefined)}
          onConfirm={() =>
            void change.mutateAsync(action).then(
              () => {
                setAction(undefined)
                toast.success(t(`success.${action}`))
                if (action === "trash") router.replace("/cases")
              },
              () => undefined,
            )
          }
        />
      )}
    </header>
  )
}

export function CaseHeading({ item, onCopy }: { item: CaseItem; onCopy?: () => void }) {
  const t = useTranslations("cases")
  return (
    <div className="min-w-0 flex-1 basis-64 space-y-1 wrap-anywhere">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="flex max-w-full items-center">
          <h1 className="mr-1 min-w-0 font-heading text-[26px] font-semibold text-primary md:text-3xl">
            № {item.number}
          </h1>
          {onCopy && (
            <>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("cardUi.copy")}
                title={t("cardUi.copy")}
                onClick={onCopy}
              >
                <Copy className="size-5" />
              </Button>
              <a
                className={buttonVariants({ variant: "ghost", size: "icon" })}
                href="https://court.gov.ua/fair/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("cardUi.registry")}
                title={t("cardUi.registry")}
              >
                <ExternalLink className="size-5" />
              </a>
            </>
          )}
        </div>
        <Badge variant="secondary">{t(item.role)}</Badge>
        {item.archivedAt && <Badge variant="warning">{t("scopeName.archive")}</Badge>}
      </div>
      {item.court && <p className="text-muted-foreground">{item.court}</p>}
    </div>
  )
}

const tabs = ["overview", "events", "members", "chat", "documents", "notes"] as const
function revealTab(node: HTMLAnchorElement | null) {
  const nav = node?.parentElement
  if (!node || !nav) return
  const left = node.offsetLeft
  const right = left + node.offsetWidth
  if (left < nav.scrollLeft) nav.scrollLeft = left
  else if (right > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = right - nav.clientWidth
}
export function CasePage({ id, tab }: { id: string; tab?: string }) {
  const t = useTranslations("cases")
  const data = useCase(id)
  const item = data.data
  const visible = tabs.filter((value) => value !== "notes" || item?.role !== "client")
  const current = visible.find((value) => value === tab) ?? "overview"
  const chat = current === "chat" && !!item
  useChatViewport(chat ? "thread" : undefined)
  return (
    <section
      data-case-chat={chat || undefined}
      className={cn(
        "min-w-0",
        chat
          ? "flex min-h-0 flex-1 flex-col overflow-hidden md:gap-2 max-md:[&>header]:hidden"
          : "@container space-y-4",
      )}
    >
      {item ? <CaseHeader key={item.id} item={item} /> : <BackLink />}
      {data.isError && item && <LoadError retry={() => data.refetch()} />}
      {data.isError && !item ? (
        <LoadError message={t("unavailable")} retry={() => data.refetch()} />
      ) : !item ? (
        <CaseLoading />
      ) : (
        <>
          <nav
            className={cn(
              "relative flex shrink-0 gap-1 overflow-x-auto border-b [scrollbar-width:none]",
              chat && "max-md:hidden",
            )}
            aria-label={t("sections")}
          >
            {visible.map((value) => (
              <Link
                key={value}
                href={`/cases/${id}${value === "overview" ? "" : `?tab=${value}`}`}
                scroll={false}
                aria-current={value === current ? "page" : undefined}
                ref={value === current ? revealTab : undefined}
                className={cn(
                  "flex min-h-11 shrink-0 items-center border-b-[3px] px-2.5 text-[15px] font-medium hover:bg-secondary focus-visible:-outline-offset-3 sm:px-3",
                  value === current
                    ? "border-accent text-primary"
                    : "border-transparent text-muted-foreground",
                )}
              >
                {t(value)}
              </Link>
            ))}
          </nav>
          {current === "overview" ? (
            <CaseOverview item={item} />
          ) : current === "members" ? (
            <>
              {item.role === "lead" && <HistoryShare caseId={item.id} />}
              <CaseMembers item={item} />
            </>
          ) : current === "events" ? (
            <CaseEvents item={item} />
          ) : (
            <Materials
              key={current}
              mode={current}
              caseId={item.id}
              caseNumber={chat ? item.number : undefined}
              embedded
            />
          )}
        </>
      )}
    </section>
  )
}

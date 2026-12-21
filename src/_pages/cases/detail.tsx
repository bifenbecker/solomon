"use client"

import { useState } from "react"
import Link from "next/link"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { Archive, ArchiveRestore, Ellipsis, PencilLine, Trash2 } from "lucide-react"
import { toast } from "sonner"
import {
  Badge,
  Button,
  buttonVariants,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui"
import { cn } from "@/shared/lib/utils"
import type { CaseItem } from "@/entities/case"
import { CaseConfirmation, useCase, useChangeCase } from "@/features/cases"
import { BackLink, CaseEvents, CaseLoading, CaseMembers, CaseOverview, LoadError } from "@/widgets/cases"
import { useChatViewport } from "@/widgets/shell"

const Materials = dynamic(() => import("@/widgets/materials").then((mod) => mod.Materials), {
  loading: CaseLoading,
})
const HistoryShare = dynamic(() => import("@/widgets/materials").then((mod) => mod.HistoryShare))

function Management({ item }: { item: CaseItem }) {
  const t = useTranslations("cases")
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState<"trash" | "archive" | "unarchive">()
  const change = useChangeCase(item.id)
  function choose(next: typeof action) {
    change.reset()
    setOpen(false)
    setAction(next)
  }
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger render={<Button variant="outline" size="icon" />} aria-label={t("manage")}>
          <Ellipsis />
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("manage")}</DialogTitle>
            <DialogDescription>№ {item.number}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Button variant="outline" onClick={() => choose(item.archivedAt ? "unarchive" : "archive")}>
              {item.archivedAt ? <ArchiveRestore /> : <Archive />}
              {t(item.archivedAt ? "action.unarchive" : "action.archive")}
            </Button>
            <Button variant="outline" className="text-destructive" onClick={() => choose("trash")}>
              <Trash2 />
              {t("action.trash")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {action && (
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
    </>
  )
}

export function CaseHeading({ item }: { item: CaseItem }) {
  const t = useTranslations("cases")
  return (
    <div className="min-w-0 flex-1 basis-64 space-y-2 wrap-anywhere">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="font-heading text-3xl font-semibold text-primary">№ {item.number}</h1>
        <Badge variant="secondary">{t(item.role)}</Badge>
        {item.archivedAt && <Badge variant="warning">{t("scopeName.archive")}</Badge>}
      </div>
      <p className="text-muted-foreground">{item.court || t("noCourt")}</p>
    </div>
  )
}

const tabs = ["overview", "events", "members", "chat", "documents", "notes"] as const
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
          ? "flex min-h-0 flex-1 flex-col overflow-hidden md:gap-2 max-md:[&>a]:hidden"
          : "@container space-y-4",
      )}
    >
      <BackLink />
      {data.isError && item && <LoadError retry={() => data.refetch()} />}
      {data.isError && !item ? (
        <LoadError message={t("unavailable")} retry={() => data.refetch()} />
      ) : !item ? (
        <CaseLoading />
      ) : (
        <>
          <header
            className={cn("flex flex-wrap items-start justify-between gap-3", chat && "max-md:hidden")}
          >
            <CaseHeading item={item} />
            {item.role !== "client" && (
              <div className="flex flex-wrap gap-2">
                <Link className={buttonVariants({ variant: "outline" })} href={`/cases/${id}/edit`}>
                  <PencilLine />
                  {t("edit")}
                </Link>
                {item.role === "lead" && <Management item={item} />}
              </div>
            )}
          </header>
          <nav
            className={cn("flex flex-wrap gap-x-1 border-b", chat && "max-md:hidden")}
            aria-label={t("sections")}
          >
            {visible.map((value) => (
              <Link
                key={value}
                href={`/cases/${id}${value === "overview" ? "" : `?tab=${value}`}`}
                scroll={false}
                aria-current={value === current ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center border-b-[3px] px-2.5 text-sm font-medium hover:bg-secondary sm:px-4",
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

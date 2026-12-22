"use client"

import { useState, type ReactNode } from "react"
import { useTranslations } from "next-intl"
import { useQuery } from "@tanstack/react-query"
import { ListFilter, RefreshCw, Search, X } from "lucide-react"
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Skeleton,
} from "@/shared/ui"
import { api } from "@/shared/api"
import { useActor } from "@/shared/session"
import { LoadError } from "./common"

export const resetFilters = { role: "", court: "", stage: "", category: "", tag: "", deadline: "" }
export type Filters = typeof resetFilters
type Options = {
  courts: string[]
  stages: string[]
  categories: string[]
  tags: string[]
  counts: Record<"active" | "archive" | "trash", number>
}

export function useCaseOptions() {
  const actor = useActor()
  return useQuery({
    queryKey: ["cases", "filters", actor.id],
    queryFn: () => api<Options>("/api/cases/filters"),
  })
}

export function CourtSuggestions({
  term,
  onSelect,
}: {
  term: string
  onSelect: (court: string) => void
}) {
  const t = useTranslations("cases")
  const options = useCaseOptions()
  const suggestions = options.data?.courts
    .filter((court) => court.toLocaleLowerCase().includes(term))
    .slice(0, 3)
  if (!suggestions?.length) return null
  return (
    <fieldset className="flex min-w-0 flex-wrap items-center gap-2" aria-label={t("court")}>
      {suggestions.map((court) => (
        <Button key={court} variant="outline" size="sm" onClick={() => onSelect(court)}>
          <span className="truncate">{court}</span>
        </Button>
      ))}
    </fieldset>
  )
}

export function CaseFilters({
  value,
  onChange,
  children,
  options,
}: {
  value: Filters
  onChange: (value: Filters) => void
  children: ReactNode
  options: ReturnType<typeof useCaseOptions>
}) {
  const t = useTranslations("cases")
  const actor = useActor()
  const [open, setOpen] = useState(false)
  const active = (Object.keys(value) as (keyof Filters)[]).filter((key) => value[key])
  function label(key: keyof Filters) {
    return key === "court" || key === "tag" ? t(key) : t(`listUi.${key}`)
  }
  function field(key: keyof Filters, items: string[]) {
    return (
      <label className="grid min-w-0 gap-1 text-sm font-medium">
        {label(key)}
        <select
          name={key}
          defaultValue={value[key]}
          className="h-11 w-full min-w-0 truncate rounded-lg border bg-card px-2 text-base"
        >
          <option value="">{t("all")}</option>
          {items.map((item) => (
            <option key={item} value={item}>
              {key === "role" ? t(item) : item}
            </option>
          ))}
        </select>
      </label>
    )
  }
  function apply(filters: Filters) {
    onChange(filters)
    setOpen(false)
  }
  function form(mobile: boolean) {
    if (options.isError) return <LoadError retry={() => options.refetch()} />
    if (!options.data) return <Skeleton className="h-40" />
    return (
      <form
        key={JSON.stringify(value)}
        className={mobile ? "flex min-h-0 flex-1 flex-col gap-3" : "grid gap-2"}
        onSubmit={(event) => {
          event.preventDefault()
          apply({ ...resetFilters, ...Object.fromEntries(new FormData(event.currentTarget)) })
        }}
      >
        <div
          className={
            mobile
              ? "grid min-h-0 content-start gap-3 overflow-y-auto overscroll-contain p-1.5"
              : "grid grid-cols-3 items-end gap-3"
          }
        >
          {actor.lawyer && field("role", ["lead", "lawyer", "client"])}
          {field("court", options.data.courts)}
          {actor.lawyer && (
            <>
              {field("stage", options.data.stages)}
              {field("category", options.data.categories)}
              {field("tag", options.data.tags)}
              <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  name="deadline"
                  value="1"
                  defaultChecked={!!value.deadline}
                />
                {label("deadline")}
              </label>
            </>
          )}
        </div>
        <div className="mt-auto flex shrink-0 justify-between gap-1 max-[800px]:[&>button]:gap-1 max-[800px]:[&>button]:px-1.5">
          <Button
            type="button"
            variant="ghost"
            onClick={(event) => {
              event.currentTarget.form?.reset()
              apply(resetFilters)
            }}
          >
            <RefreshCw />
            {t("reset")}
          </Button>
          <Button
            type="submit"
            className="bg-primary text-primary-foreground inset-ring-0 hover:bg-primary/90 active:bg-primary"
          >
            <Search />
            {t("apply")}
          </Button>
        </div>
      </form>
    )
  }
  return (
    <div className="grid min-w-0 gap-2 rounded-xl text-primary min-[801px]:bg-muted min-[801px]:p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="hidden items-center gap-2 font-heading text-[22px] font-semibold min-[801px]:flex">
          <ListFilter className="size-5" />
          {t("filters")}
        </h2>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            render={<Button variant="outline" />}
            aria-label={`${t("filters")}: ${active.length}`}
            className="min-[801px]:hidden"
          >
            <ListFilter />
            {active.length || null}
          </SheetTrigger>
          <SheetContent
            side="left"
            className="h-dvh w-[calc(100%-24px)] max-w-[400px] gap-3 overflow-hidden rounded-r-2xl p-3 pt-[calc(12px+env(safe-area-inset-top))] pb-[calc(12px+env(safe-area-inset-bottom))] pl-[calc(12px+env(safe-area-inset-left))] motion-reduce:transition-none"
          >
            <SheetHeader className="min-h-11 shrink-0 justify-center">
              <SheetTitle>{t("filters")}</SheetTitle>
              <SheetDescription className="sr-only">{t("filterHelp")}</SheetDescription>
            </SheetHeader>
            {form(true)}
          </SheetContent>
        </Sheet>
        {children}
      </div>
      <div className="hidden min-[801px]:block">{form(false)}</div>
      {!!active.length && (
        <div className="flex flex-wrap items-center gap-2">
          {active.map((key) => {
            const text =
              key === "deadline"
                ? label(key)
                : `${label(key)}: ${key === "role" ? t(value[key]) : value[key]}`
            return (
              <button
                key={key}
                type="button"
                className="flex min-h-10 max-w-full items-center gap-2 rounded-md bg-secondary px-2 text-left text-sm hover:bg-card"
                aria-label={t("listUi.remove", { filter: text })}
                onClick={() => apply({ ...value, [key]: "" })}
              >
                {text}
                <X className="size-4 shrink-0" />
              </button>
            )
          })}
          <Button
            className="underline min-[801px]:hidden"
            variant="ghost"
            onClick={() => apply(resetFilters)}
          >
            {t("reset")}
          </Button>
        </div>
      )}
    </div>
  )
}

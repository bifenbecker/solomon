"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"
import { useQuery } from "@tanstack/react-query"
import { SlidersHorizontal } from "lucide-react"
import {
  Button,
  Field,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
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
type Options = { courts: string[]; stages: string[]; categories: string[]; tags: string[] }

function useOptions(enabled: boolean) {
  const actor = useActor()
  return useQuery({
    queryKey: ["cases", "filters", actor.id],
    queryFn: () => api<Options>("/api/cases/filters"),
    enabled,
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
  const options = useOptions(true)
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
}: {
  value: Filters
  onChange: (value: Filters) => void
}) {
  const t = useTranslations("cases")
  const actor = useActor()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const options = useOptions(open)
  const count = Object.values(value).filter(Boolean).length
  function field(key: keyof Filters, items: string[]) {
    return (
      <Field>
        <Label htmlFor={`filter-${key}`}>{t(key)}</Label>
        <Select
          value={draft[key] ? `:${draft[key]}` : "all"}
          onValueChange={(next) => setDraft({ ...draft, [key]: next === "all" ? "" : next.slice(1) })}
        >
          <SelectTrigger id={`filter-${key}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("all")}</SelectItem>
            {items.map((item) => (
              <SelectItem key={item} value={`:${item}`}>
                {key === "role" ? t(item) : item}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    )
  }
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(value)
        setOpen(next)
      }}
    >
      <SheetTrigger asChild>
        <Button
          variant={count ? "secondary" : "outline"}
          aria-label={`${t("filters")}: ${count}`}
          className="max-sm:px-3"
        >
          <SlidersHorizontal />
          <span className="hidden sm:inline">{t("filters")}</span>
          {count > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
              {count}
            </span>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t("filters")}</SheetTitle>
          <SheetDescription>{t("filterHelp")}</SheetDescription>
        </SheetHeader>
        {options.isError ? (
          <LoadError retry={() => options.refetch()} />
        ) : !options.data ? (
          <Skeleton className="h-40" />
        ) : (
          <>
            {field("court", options.data.courts)}
            {actor.lawyer && (
              <>
                {field("stage", options.data.stages)}
                {field("category", options.data.categories)}
                {field("tag", options.data.tags)}
                {field("role", ["lead", "lawyer", "client"])}
                <label className="flex min-h-11 items-center gap-3 text-sm font-medium text-primary">
                  <input
                    type="checkbox"
                    className="size-5 accent-primary"
                    checked={!!draft.deadline}
                    onChange={(event) =>
                      setDraft({ ...draft, deadline: event.target.checked ? "1" : "" })
                    }
                  />
                  {t("hasDeadline")}
                </label>
              </>
            )}
          </>
        )}
        <SheetFooter>
          <Button variant="outline" onClick={() => setDraft(resetFilters)}>
            {t("reset")}
          </Button>
          <Button
            onClick={() => {
              onChange(draft)
              setOpen(false)
            }}
          >
            {t("apply")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

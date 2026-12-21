"use client"

import { type FormEvent, useRef, useState } from "react"
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query"
import { format } from "date-fns"
import { Trash2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import type { CaseItem } from "@/entities/case"
import { api, ApiProblem, post, problemDetail } from "@/shared/api"
import { useActor } from "@/shared/session"
import { recordId } from "@/shared/record-id"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui"
import { dayKey, kyiv, possibleTimes, type CalendarEvent } from "./model"

function canSchedule(item: CaseItem) {
  return (item.role === "lead" || item.role === "lawyer") && !item.archivedAt && !item.deletedAt
}

function useEventCases(id: string, picking: boolean) {
  const actor = useActor()
  const [search, setSearch] = useState("")
  const selected = useQuery({
    queryKey: ["cases", "event", actor.id, id],
    queryFn: ({ signal }) => api<CaseItem>(`/api/cases/${encodeURIComponent(id)}`, { signal }),
    enabled: !!id,
    staleTime: 0,
  })
  const cases = useInfiniteQuery({
    queryKey: ["cases", "eventOptions", actor.id, search],
    enabled: picking,
    initialPageParam: "",
    queryFn: ({ pageParam: cursor, signal }) =>
      api<{ items: CaseItem[]; nextCursor: string | null }>(
        `/api/cases?${new URLSearchParams({ q: search, cursor, sort: "number" })}`,
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor,
  })
  const checked =
    selected.isSuccess && selected.data.id === id && canSchedule(selected.data)
      ? selected.data
      : undefined
  const checking = !!id && (selected.isPending || selected.fetchStatus !== "idle")
  const unavailable = !!id && !checking && !checked
  const options =
    cases.data?.pages
      .flatMap((page) => page.items)
      .filter((item) => canSchedule(item) && !(unavailable && item.id === id)) ?? []
  // A case linked from its card may be outside the first page, but never pin it to search results.
  if (!search && checked && !options.some((item) => item.id === id)) options.unshift(checked)
  const value = options.some((item) => item.id === id) ? id : ""
  const ready = !!checked && !checking && (!picking || (cases.isSuccess && !!value))
  return {
    search,
    setSearch,
    cases,
    options,
    value,
    ready,
    checking,
    unavailable,
    recheck: selected.refetch,
  }
}

function CasePicker({
  picker,
  onSelect,
}: {
  picker: ReturnType<typeof useEventCases>
  onSelect: (item?: CaseItem) => void
}) {
  const t = useTranslations("calendar")
  const { search, setSearch, cases, options, value, checking, unavailable } = picker
  return (
    <Field>
      <Label htmlFor="find-case">{t("findCase")}</Label>
      <Input
        type="search"
        id="find-case"
        value={search}
        onChange={(event) => {
          onSelect()
          setSearch(event.target.value)
        }}
      />
      {cases.isError ? (
        <Button type="button" variant="outline" onClick={() => cases.refetch()}>
          {t("retry")}
        </Button>
      ) : (
        <Select
          value={value}
          disabled={!options.length || cases.isPending}
          onValueChange={(value) => {
            const item = options.find((option) => option.id === value)
            if (item) onSelect(item)
          }}
        >
          <SelectTrigger aria-label={t("chooseCase")}>
            <SelectValue placeholder={t("chooseCase")} />
          </SelectTrigger>
          <SelectContent>
            {options.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {[item.number, item.court?.trim()].filter(Boolean).join(" · ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {cases.isSuccess && !cases.hasNextPage && !options.length && !checking && !unavailable && (
        <output className="text-sm text-muted-foreground">{t("noCases")}</output>
      )}
      {cases.hasNextPage && (
        <Button
          variant="link"
          type="button"
          disabled={cases.isFetchingNextPage}
          onClick={() => cases.fetchNextPage()}
        >
          {t("more")}
        </Button>
      )}
    </Field>
  )
}

type Props = {
  date: Date
  event?: CalendarEvent
  title?: string
  caseId?: string
  restoreFocus: (changed: boolean) => void
  onClose: (date?: Date) => void
}

export function EventDialog({ date, event, title, caseId, restoreFocus, onClose }: Props) {
  const actor = useActor()
  const t = useTranslations("calendar")
  const shell = useTranslations("shell")
  const common = useTranslations("common")
  const client = useQueryClient()
  const changed = useRef(false)
  const [kind, setKind] = useState<CalendarEvent["kind"]>(
    event?.kind ?? (caseId ? "deadline" : "personal"),
  )
  const [selection, setCase] = useState(caseId ?? "")
  const selectedCase = kind === "personal" ? "" : event ? (event.caseId ?? "") : selection
  const picker = useEventCases(selectedCase, !event && kind !== "personal")
  const [reminders, setReminders] = useState(event?.reminders ?? [1440, 60, 15])
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<{ message: string; slot?: string }>()
  const start = event ? kyiv(event.startsAt) : date
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { isSubmitting, errors },
  } = useForm({
    mode: "onChange",
    defaultValues: {
      date: dayKey(start),
      time: event ? format(start, "HH:mm") : "10:00",
      title: title ?? "",
      court: event?.court ?? "",
      room: event?.room ?? "",
    },
  })
  const [selectedDate, selectedTime] = useWatch({ control, name: ["date", "time"] })
  const validDate = /^\d{4}-\d\d-\d\d$/.test(selectedDate) && selectedDate >= "1900-01-01"
  const times = validDate ? possibleTimes(selectedDate, selectedTime) : []
  const [offset, setOffset] = useState(start.getTimezoneOffset())
  const chosen = times.find((time) => time.getTimezoneOffset() === offset) ?? times[0]
  const timeError = !selectedTime ? t("enterTime") : validDate && !chosen && t("invalidTime")
  const busy = isSubmitting || deleting
  const locked = event?.kind === "personal" && !title
  const writable = (event ? event.editable : actor.lawyer) && (kind === "personal" || picker.ready)
  const slot = `${kind}:${selectedCase}:${chosen?.getTime()}`
  if (error?.slot && error.slot !== slot) setError(undefined)

  function finish(next?: Date) {
    changed.current = true
    for (const key of ["calendar", "cases", "notifications"])
      void client.invalidateQueries({ queryKey: [key] })
    toast.success(t(next ? "saved" : "removed"))
    onClose(next)
  }
  function showError(reason: unknown) {
    if (reason instanceof ApiProblem && reason.code === "duplicate_event") {
      setError({ message: t("duplicate"), slot })
      return
    }
    const message = problemDetail(reason, t("saveError"))
    setError({ message })
    toast.error(message)
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    return handleSubmit(async (values) => {
      if (busy || !chosen || locked || !writable) return
      setError(undefined)
      try {
        const nonce = crypto.randomUUID()
        const id = event?.id ?? recordId(actor.id, "event", nonce)
        const base = {
          id,
          nonce: event ? undefined : nonce,
          kind,
          updatedAt: event?.updatedAt,
          startsAt: new Date(chosen.getTime()).toISOString(),
          reminders,
        }
        const path = event ? `/api/calendar/${encodeURIComponent(id)}` : "/api/calendar"
        const method = event ? "PATCH" : "POST"
        if (kind === "personal") {
          const { recipients, seal } = await import("@/shared/crypto")
          const devices = await recipients()
          const cipher = await seal(values.title.trim(), `calendar:${id}`, devices)
          await post(
            path,
            { ...base, title: cipher, recipients: devices.map((device) => device.id) },
            method,
          )
        } else {
          const hearing = kind === "hearing" ? { room: values.room, court: values.court } : {}
          await post(path, { ...base, caseId: selectedCase, ...hearing }, method)
        }
        finish(chosen)
      } catch (reason) {
        showError(reason)
      }
    })(e)
  }

  async function remove() {
    if (!event || busy || !writable) return
    setDeleting(true)
    try {
      await api(
        `/api/calendar/${encodeURIComponent(event.id)}?updatedAt=${encodeURIComponent(event.updatedAt)}`,
        { method: "DELETE" },
      )
      finish()
    } catch (reason) {
      showError(reason)
      setDeleting(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!busy && !open) onClose()
      }}
    >
      <DialogContent
        showCloseButton={!locked}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          restoreFocus(changed.current)
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(locked ? "personal" : event ? "edit" : "add")}</DialogTitle>
          <DialogDescription>
            {locked ? t("lockedHelp") : `${t("zone")} · ${t(`${kind}Visibility`)}`}
          </DialogDescription>
        </DialogHeader>
        {locked ? (
          <time dateTime={event.startsAt} className="text-sm font-medium">
            {format(start, "dd.MM.yyyy HH:mm")} · {t("zone")}
          </time>
        ) : (
          <form id="calendar-event" className="space-y-4" onSubmit={submit}>
            <Field>
              <Label htmlFor="kind">{t("kind")}</Label>
              <Select
                value={kind}
                disabled={!!event}
                onValueChange={(value) => setKind(value as CalendarEvent["kind"])}
              >
                <SelectTrigger id="kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["personal", "hearing", "deadline"] as const).map((item) => (
                    <SelectItem key={item} value={item}>
                      {t(item)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {kind === "personal" ? (
              <Field>
                <Label htmlFor="title">{t("privateTitle")}</Label>
                <Input
                  id="title"
                  autoComplete="off"
                  required
                  maxLength={200}
                  aria-invalid={!!errors.title}
                  aria-describedby={errors.title ? "title-error" : undefined}
                  {...register("title", { validate: (value) => kind !== "personal" || !!value.trim() })}
                />
                <FieldError id="title-error">{errors.title ? t("enterTitle") : null}</FieldError>
              </Field>
            ) : event ? (
              <p className="font-medium text-primary">
                {t("caseNumber", { number: event.caseNumber ?? "" })}
              </p>
            ) : (
              <CasePicker
                picker={picker}
                onSelect={(item) => {
                  setCase(item?.id ?? "")
                  setValue("court", item?.court ?? "")
                }}
              />
            )}
            {(picker.checking || (!event && kind !== "personal" && picker.cases.isPending)) && (
              <output className="block text-sm text-muted-foreground">{common("loading")}</output>
            )}
            {picker.unavailable && (
              <div className="space-y-2">
                <FieldError>{t("caseUnavailable")}</FieldError>
                <Button type="button" variant="outline" onClick={() => picker.recheck()}>
                  {t("retry")}
                </Button>
              </div>
            )}
            {kind === "hearing" && (
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
                <Field>
                  <Label htmlFor="court">{t("court")}</Label>
                  <Input id="court" maxLength={500} {...register("court")} />
                </Field>
                <Field>
                  <Label htmlFor="room">{t("room")}</Label>
                  <Input id="room" maxLength={80} {...register("room")} />
                </Field>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <Label htmlFor="date">{t("date")}</Label>
                <Input
                  id="date"
                  type="date"
                  min="1900-01-01"
                  max="9999-12-31"
                  required
                  aria-invalid={!validDate}
                  aria-describedby={!validDate ? "date-error" : undefined}
                  {...register("date")}
                />
                <FieldError id="date-error">{!validDate && t("invalidDate")}</FieldError>
              </Field>
              <Field>
                <Label htmlFor="time">{t("time")}</Label>
                <Input
                  id="time"
                  type="time"
                  required
                  aria-invalid={!!timeError}
                  aria-describedby={timeError ? "time-error" : undefined}
                  {...register("time")}
                />
                <FieldError id="time-error">{timeError}</FieldError>
              </Field>
            </div>
            {times.length > 1 && (
              <Field>
                <Label htmlFor="offset">{t("repeatedTime")}</Label>
                <Select
                  value={String(chosen.getTimezoneOffset())}
                  onValueChange={(value) => setOffset(Number(value))}
                >
                  <SelectTrigger id="offset">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {times.map((time) => (
                      <SelectItem key={time.getTime()} value={String(time.getTimezoneOffset())}>
                        UTC{format(time, "xxx")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <fieldset>
              <legend className="text-sm font-medium text-primary">{t("reminders")}</legend>
              <div className="flex flex-wrap gap-x-4">
                {[1440, 60, 15].map((value) => (
                  <Label key={value} className="min-h-11 cursor-pointer">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={reminders.includes(value)}
                      onChange={(e) =>
                        setReminders(
                          e.target.checked
                            ? [...reminders, value].sort((a, b) => b - a)
                            : reminders.filter((v) => v !== value),
                        )
                      }
                    />
                    {t(`before${value}`)}
                  </Label>
                ))}
              </div>
            </fieldset>
          </form>
        )}
        <FieldError>{error?.message}</FieldError>
        <DialogFooter>
          {locked && (
            <Button type="button" disabled={busy} onClick={() => onClose()}>
              {shell("close")}
            </Button>
          )}
          {event && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive sm:mr-auto"
                  disabled={busy || !writable}
                >
                  <Trash2 aria-hidden="true" />
                  {t("delete")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("deleteEvent")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("irreversible")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={remove}>
                    {t("delete")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {!locked && (
            <>
              <Button variant="outline" type="button" disabled={busy} onClick={() => onClose()}>
                {t("cancel")}
              </Button>
              <Button form="calendar-event" type="submit" disabled={busy || !chosen || !writable}>
                {t(isSubmitting ? "saving" : "save")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

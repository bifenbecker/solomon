"use client"

import { useState } from "react"
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query"
import { format } from "date-fns"
import { Trash2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import type { CaseItem } from "@/entities/case"
import { api, post } from "@/shared/api"
import { useActor } from "@/shared/session"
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
  FieldDescription,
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

function CasePicker({ id, onSelect }: { id: string; onSelect: (item: CaseItem) => void }) {
  const t = useTranslations("calendar")
  const actor = useActor()
  const [search, setSearch] = useState("")
  const selected = useQuery({
    queryKey: ["cases", "event", actor.id, id],
    queryFn: () => api<CaseItem>(`/api/cases/${encodeURIComponent(id)}`),
    enabled: !!id,
  })
  const cases = useInfiniteQuery({
    queryKey: ["cases", "eventOptions", actor.id, search],
    initialPageParam: "",
    queryFn: ({ pageParam: cursor }) =>
      api<{ items: CaseItem[]; nextCursor: string | null }>(
        `/api/cases?${new URLSearchParams({ q: search, cursor, sort: "number" })}`,
      ),
    getNextPageParam: (page) => page.nextCursor,
  })
  const options =
    cases.data?.pages.flatMap((page) => page.items).filter((item) => item.role !== "client") ?? []
  if (selected.data && selected.data.role !== "client" && !options.some((item) => item.id === id))
    options.unshift(selected.data)
  return (
    <Field>
      <Label htmlFor="find-case">{t("findCase")}</Label>
      <Input
        type="search"
        id="find-case"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {cases.isError ? (
        <Button type="button" variant="outline" onClick={() => cases.refetch()}>
          {t("retry")}
        </Button>
      ) : (
        <Select
          value={id}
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
                {item.number} · {item.court}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {cases.isSuccess && !options.length && <FieldDescription>{t("noCases")}</FieldDescription>}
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
  onClose: (date?: Date) => void
}

export function EventDialog({ date, event, title, caseId, onClose }: Props) {
  const t = useTranslations("calendar")
  const client = useQueryClient()
  const [kind, setKind] = useState<CalendarEvent["kind"]>(
    event?.kind ?? (caseId ? "deadline" : "personal"),
  )
  const [selectedCase, setCase] = useState(event?.caseId ?? caseId ?? "")
  const [reminders, setReminders] = useState(event?.reminders ?? [1440, 60, 15])
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState("")
  const start = event ? kyiv(event.startsAt) : date
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { isSubmitting, errors },
  } = useForm({
    defaultValues: {
      date: dayKey(start),
      time: event ? format(start, "HH:mm") : "10:00",
      title: title ?? "",
      court: event?.court ?? "",
      room: event?.room ?? "",
    },
  })
  const [selectedDate, selectedTime] = useWatch({ control, name: ["date", "time"] })
  const times = possibleTimes(selectedDate, selectedTime)
  const [offset, setOffset] = useState(start.getTimezoneOffset())
  const chosen = times.find((time) => time.getTimezoneOffset() === offset) ?? times[0]
  const busy = isSubmitting || deleting
  const locked = event?.kind === "personal" && !title

  function finish(next?: Date) {
    for (const key of ["calendar", "cases", "notifications"])
      void client.invalidateQueries({ queryKey: [key] })
    toast.success(t(next ? "saved" : "removed"))
    onClose(next)
  }
  function showError(reason: unknown) {
    const code = reason instanceof Error ? reason.message : ""
    setError(
      t(
        code === "duplicate_event"
          ? "duplicate"
          : code === "event_changed"
            ? "changed"
            : code === "device_changed"
              ? "devicesChanged"
              : "saveError",
      ),
    )
  }
  const submit = handleSubmit(async (values) => {
    setError("")
    if (!chosen || locked) return
    if (kind !== "personal" && !selectedCase) {
      setError(t("chooseCase"))
      return
    }
    try {
      const id = event?.id ?? crypto.randomUUID()
      const base = {
        id,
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
  })

  async function remove() {
    if (!event) return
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(event ? "edit" : "add")}</DialogTitle>
          <DialogDescription>
            {t("zone")} · {t(`${kind}Visibility`)}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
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
                disabled={locked}
                required
                maxLength={200}
                aria-invalid={!!errors.title}
                {...register("title", { validate: (value) => kind !== "personal" || !!value.trim() })}
              />
              <FieldError>{locked ? t("locked") : errors.title ? t("enterTitle") : null}</FieldError>
            </Field>
          ) : event ? (
            <p className="font-medium text-primary">
              {t("caseNumber", { number: event.caseNumber ?? "" })}
            </p>
          ) : (
            <CasePicker
              id={selectedCase}
              onSelect={(item) => {
                setCase(item.id)
                setValue("court", item.court)
              }}
            />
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
                {...register("date")}
              />
            </Field>
            <Field>
              <Label htmlFor="time">{t("time")}</Label>
              <Input id="time" type="time" required {...register("time")} />
            </Field>
          </div>
          {!chosen && <FieldError>{t("invalidTime")}</FieldError>}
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
          <FieldError>{error}</FieldError>
          <DialogFooter>
            {event && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-destructive sm:mr-auto"
                    disabled={busy}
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
            <Button variant="outline" type="button" disabled={busy} onClick={() => onClose()}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={busy || !chosen || locked}>
              {t(isSubmitting ? "saving" : "save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

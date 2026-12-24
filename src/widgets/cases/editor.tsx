"use client"

import { useEffect, useRef, useState, type SubmitEvent } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { Controller, useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "@/shared/validation"
import { ArrowLeft, ChevronDown, LockKeyhole } from "lucide-react"
import { toast } from "sonner"
import { Button, Card, Field, FieldDescription, FieldError, Input, Label } from "@/shared/ui"
import type { CaseItem } from "@/entities/case"
import { parseParties, partiesLimit, serializeParties } from "@/entities/case/parties"
import { importParties } from "@/entities/case/party-import"
import { syncCase, useInvalidation, type RegistryItem } from "@/features/cases"
import { post, problemDetail } from "@/shared/api"
import { numberKey } from "@/shared/case-number"
import { recordId } from "@/shared/record-id"
import { useActor } from "@/shared/session"
import { CaseTime } from "./common"
import { PartiesEditor } from "./parties"

const keys = ["court", "proceeding", "judge", "category", "stage"] as const
function focusHeading(heading: HTMLHeadingElement | null) {
  heading?.focus()
}
const splitTags = (value: string) => [
  ...new Set(
    value
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean),
  ),
]
const field = z.string().trim().max(512)
const schema = z.object({
  court: field,
  proceeding: field,
  judge: field,
  category: field,
  stage: field,
  parties: z.string().trim().max(partiesLimit),
  tracking: z.boolean(),
  tags: z.string().refine((value) => {
    const tags = splitTags(value)
    return tags.length <= 50 && tags.every((tag) => tag.length <= 80)
  }),
})

type Props = {
  number: string
  item?: CaseItem
  preview?: RegistryItem
  parties?: string | null
  onBack?: () => void
}

export function CaseEditor({ number, item, preview, parties, onBack }: Props) {
  const t = useTranslations("cases")
  const router = useRouter()
  const refresh = useInvalidation()
  const actor = useActor()
  const [nonce] = useState(() => crypto.randomUUID())
  const id = item?.id ?? recordId(actor.id, "case", nonce)
  const defaults = item ?? preview
  const [imported] = useState(() => (item ? "" : importParties("", preview?.participants)))
  const known = keys.filter((key) => preview?.[key])
  const missing = keys.filter((key) => !preview?.[key])
  const corrections = useRef<HTMLDetailsElement>(null)
  const extra = useRef<HTMLDetailsElement>(null)
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    mode: "onChange",
    resolver: zodResolver(schema),
    defaultValues: {
      court: defaults?.court ?? "",
      proceeding: defaults?.proceeding ?? "",
      judge: defaults?.judge ?? "",
      category: defaults?.category ?? "",
      stage: defaults?.stage ?? "",
      parties: parties ?? imported ?? "",
      tags: item?.tags.join(", ") ?? "",
      tracking: item?.tracking ?? true,
    },
  })
  useEffect(() => {
    if (!isDirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [isDirty])
  function submit(event: SubmitEvent<HTMLFormElement>) {
    return handleSubmit(
      async (values) => {
        const fields = keys.filter((key) => values[key] !== (defaults?.[key] ?? "").trim())
        const changedMatch = fields.includes("court") || fields.includes("proceeding")
        const differentSource = (["court", "proceeding"] as const).some(
          (key) => numberKey(values[key]) !== numberKey(defaults?.[key] ?? ""),
        )
        if (differentSource && parties === null) {
          setError("root", { message: t("lockedEdit") })
          return
        }
        if (differentSource && values.parties) {
          const { items, legacy } = parseParties(values.parties)
          if (items.some((party) => party.dsa)) {
            if (extra.current) extra.current.open = true
            setError("root", { message: t("partyUi.mismatch") })
            return
          }
          values.parties = serializeParties({ items, legacy })
        }
        const payload: Partial<CaseItem> = {
          ...Object.fromEntries((item ? fields : keys).map((key) => [key, values[key]])),
          ...(!item && { manualFields: fields }),
          ...(!item || values.tags !== item.tags.join(", ") ? { tags: splitTags(values.tags) } : {}),
          ...(!item || values.tracking !== item.tracking ? { tracking: values.tracking } : {}),
        }
        if (parties !== null && values.parties !== (parties ?? "").trim()) {
          try {
            const { seal, recipients } = await import("@/shared/crypto")
            payload.parties = values.parties
              ? await seal(values.parties, `parties:${id}`, await recipients(item?.id))
              : null
          } catch {
            if (extra.current) extra.current.open = true
            setError("parties", { message: t("encryptError") }, { shouldFocus: true })
            return
          }
        }
        try {
          if (!item) await post("/api/cases", { ...payload, id, nonce, number })
          else if (Object.keys(payload).length)
            await post(
              `/api/cases/${id}`,
              { ...payload, partiesVersion: 2, updatedAt: item.updatedAt },
              "PATCH",
            )
        } catch (error) {
          const message = problemDetail(error, t("saveError"))
          setError("root", { message })
          toast.error(message)
          return
        }
        let description: string | undefined
        if (values.tracking && (!item?.tracking || changedMatch)) {
          try {
            const result = await syncCase(id, changedMatch ? undefined : preview)
            if (result.status === "ambiguous") description = t("ambiguous")
          } catch {
            description = t("syncLater")
          }
        }
        void refresh("cases", "registry", "calendar")
        const title = t(item ? "saved" : "created")
        if (description) toast.info(title, { description, duration: 8000 })
        else toast.success(title)
        router.replace(`/cases/${id}`)
      },
      (invalid) => {
        if (corrections.current && known.some((key) => invalid[key])) corrections.current.open = true
        if (extra.current && (invalid.tags || invalid.parties)) extra.current.open = true
      },
    )(event)
  }
  function inputs(fields: typeof known) {
    return (
      <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2">
        {fields.map((key) => (
          <Field key={key} className={key === "court" ? "col-span-full" : ""}>
            <Label htmlFor={key}>{t(key)}</Label>
            <Input id={key} {...register(key)} maxLength={512} aria-invalid={!!errors[key]} />
            {errors[key] && <FieldError>{t("fieldLimit")}</FieldError>}
          </Field>
        ))}
      </div>
    )
  }
  const summary =
    "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-medium text-primary [&::-webkit-details-marker]:hidden"
  return (
    <>
      <Button
        variant="ghost"
        className="px-0"
        disabled={isSubmitting}
        onClick={() => {
          if (isDirty && !window.confirm(t("editorUi.discard"))) return
          if (onBack) onBack()
          else router.push(`/cases/${id}`)
        }}
      >
        <ArrowLeft />
        {t(item ? "editorUi.back" : "editorUi.other")}
      </Button>
      <h1
        tabIndex={-1}
        ref={focusHeading}
        className="font-heading text-3xl font-semibold wrap-anywhere text-primary"
      >
        № {number}
      </h1>
      <form onSubmit={submit} autoComplete="off">
        <Card className="@container space-y-5 sm:p-6">
          <h2 className="font-heading text-xl font-semibold text-primary">
            {t(
              item
                ? "editorUi.edit"
                : !preview
                  ? "editorUi.manualTitle"
                  : missing.length
                    ? "editorUi.partial"
                    : "editorUi.found",
            )}
          </h2>
          {preview && (
            <>
              <p className="text-sm text-muted-foreground">
                {t("sourceDate")} <CaseTime date={preview.updatedAt} />
              </p>
              <dl className="divide-y wrap-anywhere">
                {known.map((key) => (
                  <div key={key} className="grid gap-1 py-3 @lg:grid-cols-[35%_1fr]">
                    <dt className="text-muted-foreground">{t(key)}</dt>
                    <dd>{preview[key]}</dd>
                  </div>
                ))}
                {preview.nextHearing && (
                  <div className="grid gap-1 py-3 @lg:grid-cols-[35%_1fr]">
                    <dt className="text-muted-foreground">{t("nextHearing")}</dt>
                    <dd>
                      <CaseTime date={preview.nextHearing} />
                    </dd>
                  </div>
                )}
              </dl>
              {known.length > 0 && (
                <details ref={corrections} className="group">
                  <summary className={summary}>
                    {t("editorUi.correct")}
                    <ChevronDown className="size-4 group-open:rotate-180" />
                  </summary>
                  {inputs(known)}
                </details>
              )}
            </>
          )}
          {missing.length > 0 && (
            <>
              <p className="text-sm text-muted-foreground">
                {t(preview ? "editorUi.later" : "editorUi.optional")}
              </p>
              {inputs(missing)}
            </>
          )}
          <details
            ref={extra}
            className="group space-y-4 border-t pt-2"
            open={!!item || imported !== ""}
          >
            <summary className={summary}>
              {t("editorUi.extra")}
              <ChevronDown className="size-4 group-open:rotate-180" />
            </summary>
            <Field>
              <Label htmlFor="tags">{t("tags")}</Label>
              <Input
                id="tags"
                {...register("tags")}
                aria-describedby={errors.tags ? "tags-help tags-error" : "tags-help"}
                aria-invalid={!!errors.tags}
              />
              <FieldDescription id="tags-help">{t("tagsHelp")}</FieldDescription>
              {errors.tags && <FieldError id="tags-error">{t("tagsLimit")}</FieldError>}
            </Field>
            <Controller
              name="parties"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <fieldset
                  ref={field.ref}
                  tabIndex={-1}
                  className="min-w-0 space-y-2"
                  disabled={isSubmitting}
                  aria-describedby={error ? "parties-help parties-error" : "parties-help"}
                  aria-invalid={!!error}
                >
                  <legend className="flex items-center gap-2 text-sm font-medium text-primary">
                    <LockKeyhole className="size-4" />
                    {t("parties")}
                  </legend>
                  <FieldDescription id="parties-help">
                    {t(parties === null ? "lockedEdit" : "partiesHelp")}
                  </FieldDescription>
                  {imported === null && (
                    <p className="text-sm text-warning">
                      {t("partyUi.limit")} {t("partyUi.manual")}
                    </p>
                  )}
                  <FieldError id="parties-error">
                    {error?.type === "too_big" ? t("partyUi.limit") : error?.message}
                  </FieldError>
                  {parties !== null && <PartiesEditor value={field.value} onChange={field.onChange} />}
                </fieldset>
              )}
            />
          </details>
          <label className="flex min-h-11 items-start gap-3">
            <input
              type="checkbox"
              className="mt-0.5 size-5 shrink-0 accent-primary"
              {...register("tracking")}
            />
            <span className="text-sm font-medium text-primary">
              {t("track")}
              {!defaults && (
                <span className="mt-1 block font-normal text-muted-foreground">
                  {t("editorUi.tracking")}
                </span>
              )}
            </span>
          </label>
          <FieldError>{errors.root?.message}</FieldError>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {t(isSubmitting ? "working" : item ? "editorUi.save" : "save")}
          </Button>
        </Card>
      </form>
    </>
  )
}

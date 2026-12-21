"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "@/shared/validation"
import { LockKeyhole, Save } from "lucide-react"
import { toast } from "sonner"
import {
  Button,
  buttonVariants,
  Card,
  Field,
  FieldDescription,
  FieldError,
  Input,
  Label,
  Textarea,
} from "@/shared/ui"
import type { CaseItem } from "@/entities/case"
import { syncCase, useInvalidation, type RegistryItem } from "@/features/cases"
import { post, problemDetail } from "@/shared/api"
import { recordId } from "@/shared/record-id"
import { useActor } from "@/shared/session"

const keys = ["court", "proceeding", "judge", "category", "stage"] as const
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
  parties: z.string().trim().max(12000),
  tracking: z.boolean(),
  tags: z.string().refine((value) => {
    const tags = splitTags(value)
    return tags.length <= 50 && tags.every((tag) => tag.length <= 80)
  }),
})

type Props = { number: string; item?: CaseItem; preview?: RegistryItem; parties?: string | null }

export function CaseEditor({ number, item, preview, parties }: Props) {
  const t = useTranslations("cases")
  const router = useRouter()
  const refresh = useInvalidation()
  const actor = useActor()
  const [nonce] = useState(() => crypto.randomUUID())
  const id = item?.id ?? recordId(actor.id, "case", nonce)
  const defaults = item ?? preview
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    mode: "onChange",
    resolver: zodResolver(schema),
    defaultValues: {
      court: defaults?.court ?? "",
      proceeding: defaults?.proceeding ?? "",
      judge: defaults?.judge ?? "",
      category: defaults?.category ?? "",
      stage: defaults?.stage ?? "",
      parties: parties ?? "",
      tags: item?.tags.join(", ") ?? "",
      tracking: item?.tracking ?? true,
    },
  })
  const submit = handleSubmit(async (values) => {
    const fields = keys.filter((key) => values[key] !== (defaults?.[key] ?? "").trim())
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
        setError("parties", { message: t("encryptError") }, { shouldFocus: true })
        return
      }
    }
    try {
      if (!item) await post("/api/cases", { ...payload, id, nonce, number })
      else if (Object.keys(payload).length)
        await post(`/api/cases/${id}`, { ...payload, updatedAt: item.updatedAt }, "PATCH")
    } catch (error) {
      const message = problemDetail(error, t("saveError"))
      setError("root", { message })
      toast.error(message)
      return
    }
    const changedMatch = fields.includes("court") || fields.includes("proceeding")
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
  })
  return (
    <form className="space-y-4" onSubmit={submit} autoComplete="off">
      <Card className="@container space-y-4 sm:p-6">
        <div>
          <h2 className="font-heading text-xl font-semibold text-primary">{t("details")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("fieldsHelp")}</p>
        </div>
        <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2">
          {keys.map((key) => (
            <Field key={key} className={key === "court" ? "col-span-full" : ""}>
              <Label htmlFor={key}>{t(key)}</Label>
              <Input id={key} {...register(key)} maxLength={512} aria-invalid={!!errors[key]} />
              {errors[key] && <FieldError>{t("fieldLimit")}</FieldError>}
            </Field>
          ))}
        </div>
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
        <label className="flex items-start gap-3 border-t pt-4">
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-primary"
            {...register("tracking")}
          />
          <span className="text-sm font-medium text-primary">
            {t("track")}
            <span className="mt-1 block font-normal text-muted-foreground">{t("trackHelp")}</span>
          </span>
        </label>
      </Card>
      <Card className="sm:p-6">
        <Field>
          <Label htmlFor="parties">
            <LockKeyhole className="size-4" />
            {t("parties")}
          </Label>
          {parties === null ? (
            <FieldDescription>{t("lockedEdit")}</FieldDescription>
          ) : (
            <>
              <Textarea
                id="parties"
                spellCheck={false}
                autoComplete="off"
                {...register("parties")}
                maxLength={12000}
                aria-describedby="parties-help"
                aria-invalid={!!errors.parties}
              />
              <FieldDescription id="parties-help">{t("partiesHelp")}</FieldDescription>
              <FieldError>{errors.parties?.message}</FieldError>
            </>
          )}
        </Field>
      </Card>
      <FieldError>{errors.root?.message}</FieldError>
      <div className="flex flex-wrap justify-end gap-2">
        <Link className={buttonVariants({ variant: "outline" })} href={item ? `/cases/${id}` : "/cases"}>
          {t("cancel")}
        </Link>
        <Button type="submit" disabled={isSubmitting}>
          <Save />
          {isSubmitting ? t("working") : t("save")}
        </Button>
      </div>
    </form>
  )
}

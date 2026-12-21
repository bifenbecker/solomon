"use client"

import { useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { Check, PencilLine, Search } from "lucide-react"
import { useActor } from "@/shared/session"
import { api } from "@/shared/api"
import { Badge, Button, Card, Field, FieldError, Input, Label } from "@/shared/ui"
import type { CaseItem } from "@/entities/case"
import { isNumber, useCase, useParties, type RegistryItem } from "@/features/cases"
import { BackLink, CaseEditor, CaseLoading, CaseTime, LoadError } from "@/widgets/cases"

function EditForm({ item: initialItem }: { item: CaseItem }) {
  const [item] = useState(initialItem)
  const parties = useParties(item)
  return parties === undefined ? (
    <CaseLoading />
  ) : (
    <CaseEditor item={item} number={item.number} parties={parties} />
  )
}

export function EditCasePage({ id }: { id: string }) {
  const t = useTranslations("cases")
  const query = useCase(id)
  const item = query.data
  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <BackLink item={item} />
      <h1 className="font-heading text-3xl font-semibold text-primary">{t("editTitle")}</h1>
      {query.isError && item && <LoadError retry={() => query.refetch()} />}
      {(query.isError && !item) || item?.role === "client" ? (
        <LoadError message={t("unavailable")} retry={() => query.refetch()} />
      ) : item ? (
        <EditForm key={item.id} item={item} />
      ) : (
        <CaseLoading />
      )}
    </section>
  )
}

function Preview({ item, onSelect }: { item: RegistryItem; onSelect: () => void }) {
  const t = useTranslations("cases")
  return (
    <Card className="@container space-y-4 wrap-anywhere sm:p-6">
      <h3 className="text-lg font-semibold text-primary">{item.court || t("noCourt")}</h3>
      <dl className="grid grid-cols-1 gap-4 @lg:grid-cols-2">
        {(["proceeding", "judge", "category", "stage", "nextHearing"] as const).map((key) => (
          <div key={key} className="space-y-1">
            <dt className="text-sm text-muted-foreground">{t(key)}</dt>
            <dd>
              {!item[key] ? (
                <Badge variant="warning">{t("missing")}</Badge>
              ) : key === "nextHearing" ? (
                <CaseTime date={item[key]} />
              ) : (
                item[key]
              )}
            </dd>
          </div>
        ))}
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">{t("sourceDate")}</dt>
          <dd>
            <CaseTime date={item.updatedAt} />
          </dd>
        </div>
      </dl>
      <Button onClick={onSelect}>
        <Check />
        {t("choose")}
      </Button>
    </Card>
  )
}

export function CreateCasePage({ initialNumber }: { initialNumber: string }) {
  const actor = useActor()
  const t = useTranslations("cases")
  const [number, setNumber] = useState(isNumber(initialNumber) ? initialNumber : "")
  const numberInput = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState(number)
  const [touched, setTouched] = useState(false)
  const [choice, setChoice] = useState<RegistryItem | "manual">()
  const preview = useQuery({
    queryKey: ["registry", "search", search],
    queryFn: ({ signal }) =>
      api<{ items: RegistryItem[]; truncated: boolean }>(
        `/api/registry/search?number=${encodeURIComponent(search)}`,
        { signal },
      ),
    enabled: actor.lawyer && !!search && !choice,
    retry: false,
  })
  const normalized = number.replace(/[№\s]/gu, "")
  const invalid = touched && !isNumber(normalized)
  function lookup(manual: boolean) {
    if (!isNumber(normalized)) {
      setTouched(true)
      numberInput.current?.focus()
      return
    }
    setSearch(normalized)
    if (manual) setChoice("manual")
    else if (search === normalized) void preview.refetch()
  }
  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <BackLink />
      <h1 className="font-heading text-3xl font-semibold text-primary">{t("add")}</h1>
      {!actor.lawyer ? (
        <LoadError message={t("unavailable")} />
      ) : choice ? (
        <>
          <Card className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 wrap-anywhere">
              <p className="text-sm text-muted-foreground">
                {t(choice === "manual" ? "manual" : "fromRegistry")}
              </p>
              <h2 className="text-xl font-semibold text-primary">№ {search}</h2>
            </div>
            <Button variant="outline" onClick={() => setChoice(undefined)}>
              <PencilLine />
              {t("changeNumber")}
            </Button>
          </Card>
          <CaseEditor number={search} preview={choice === "manual" ? undefined : choice} />
        </>
      ) : (
        <>
          <Card className="@container sm:p-6">
            <form
              noValidate
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault()
                lookup(false)
              }}
            >
              <Field>
                <Label htmlFor="case-number">{t("number")}</Label>
                <div className="flex flex-col gap-2 @md:flex-row">
                  <Input
                    ref={numberInput}
                    required
                    id="case-number"
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={128}
                    value={number}
                    onChange={(event) => {
                      setNumber(event.target.value)
                      setTouched(true)
                      setSearch("")
                    }}
                    aria-invalid={invalid}
                    aria-describedby={invalid ? "number-error" : undefined}
                  />
                  <Button type="submit" disabled={preview.isFetching}>
                    <Search />
                    {t(preview.isFetching ? "working" : "find")}
                  </Button>
                </div>
                {invalid && <FieldError id="number-error">{t("numberError")}</FieldError>}
              </Field>
              <p className="text-sm text-muted-foreground">{t("previewHelp")}</p>
            </form>
          </Card>
          {search &&
            (preview.isError ? (
              <LoadError message={t("registryError")} retry={() => preview.refetch()} />
            ) : preview.isPending ? (
              <CaseLoading />
            ) : preview.data.items.length ? (
              <>
                <h2 className="font-heading text-xl font-semibold text-primary">{t("chooseTitle")}</h2>
                {preview.data.truncated && <p className="text-sm text-warning">{t("truncated")}</p>}
                {preview.data.items.map((item, index) => (
                  <Preview
                    item={item}
                    key={`${item.court}-${item.proceeding}-${index}`}
                    onSelect={() => setChoice(item)}
                  />
                ))}
              </>
            ) : (
              <Card>
                <output>{t("noRegistry")}</output>
              </Card>
            ))}
          <Button variant="outline" onClick={() => lookup(true)}>
            <PencilLine />
            {t("manual")}
          </Button>
        </>
      )}
    </section>
  )
}

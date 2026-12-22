"use client"

import { useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { ChevronRight, Search } from "lucide-react"
import { useActor } from "@/shared/session"
import { api } from "@/shared/api"
import { isNumber } from "@/shared/case-number"
import { Button, Card, Field, FieldError, Input, Label } from "@/shared/ui"
import type { CaseItem } from "@/entities/case"
import { useCase, useParties, type RegistryItem } from "@/features/cases"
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
    <section className="mx-auto max-w-[736px] space-y-5">
      {(!item || item.role === "client" || item.deletedAt) && <BackLink item={item} />}
      {query.isError && item && <LoadError retry={() => query.refetch()} />}
      {(query.isError && !item) || item?.role === "client" || item?.deletedAt ? (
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
    <Button
      type="button"
      variant="ghost"
      className="w-full justify-between px-2 py-3 text-left"
      onClick={onSelect}
    >
      <span className="min-w-0 wrap-anywhere">
        {item.court || t("noCourt")}
        <span className="block font-normal text-muted-foreground">
          {[item.proceeding, item.judge, item.stage].filter(Boolean).join(" · ")}
        </span>
        {item.nextHearing && <CaseTime date={item.nextHearing} />}
      </span>
      <ChevronRight />
    </Button>
  )
}

export function CreateCasePage({ initialNumber }: { initialNumber: string }) {
  const actor = useActor()
  const t = useTranslations("cases")
  const [number, setNumber] = useState(() => {
    const value = initialNumber.replace(/[№\s]/gu, "")
    return isNumber(value) ? value : ""
  })
  const numberInput = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState(number)
  const [invalid, setInvalid] = useState(false)
  const [choice, setChoice] = useState<RegistryItem | "manual">()
  const preview = useQuery({
    queryKey: ["registry", "search", search],
    queryFn: ({ signal }) =>
      api<{ items: RegistryItem[]; truncated: boolean }>(
        `/api/registry/search?number=${encodeURIComponent(search)}`,
        { signal },
      ),
    enabled: actor.lawyer && !!search && !choice,
    staleTime: "static",
    gcTime: 0,
    retry: false,
  })
  const selected = choice ?? (preview.data?.items.length === 1 ? preview.data.items[0] : undefined)
  function lookup(manual: boolean) {
    const normalized = number.replace(/[№\s]/gu, "")
    if (!isNumber(normalized)) {
      setInvalid(true)
      numberInput.current?.focus()
      return
    }
    setNumber(normalized)
    if (manual) setChoice("manual")
    else if (search === normalized) void preview.refetch()
    else setSearch(normalized)
  }
  return (
    <section className="mx-auto max-w-[736px] space-y-5">
      {(!actor.lawyer || !selected) && <BackLink />}
      {!actor.lawyer ? (
        <LoadError message={t("unavailable")} />
      ) : selected ? (
        <CaseEditor
          number={number}
          preview={selected === "manual" ? undefined : selected}
          onBack={() => {
            setChoice(undefined)
            setSearch("")
          }}
        />
      ) : (
        <>
          <h1 className="font-heading text-3xl font-semibold text-primary">{t("editorUi.new")}</h1>
          <Card className="@container space-y-4 sm:p-6">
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
                    placeholder={t("editorUi.example")}
                    value={number}
                    onChange={(event) => {
                      setNumber(event.target.value)
                      setInvalid(false)
                      setSearch("")
                    }}
                    aria-invalid={invalid}
                    aria-describedby={invalid ? "number-error number-help" : "number-help"}
                  />
                  <Button type="submit" disabled={preview.isFetching}>
                    <Search />
                    {t(preview.isFetching ? "working" : "editorUi.check")}
                  </Button>
                </div>
                {invalid && <FieldError id="number-error">{t("editorUi.invalid")}</FieldError>}
              </Field>
              <p id="number-help" className="text-sm text-muted-foreground">
                {t("editorUi.help")}
              </p>
            </form>
            <div aria-live="polite">
              {search &&
                (preview.isError ? (
                  <LoadError message={t("registryError")} retry={() => preview.refetch()} />
                ) : preview.isPending ? (
                  <CaseLoading />
                ) : preview.data.items.length ? (
                  <>
                    <h2 className="font-heading text-xl font-semibold text-primary">
                      {t("editorUi.choose")}
                    </h2>
                    {preview.data.truncated && <p className="text-sm text-warning">{t("truncated")}</p>}
                    <div className="divide-y">
                      {preview.data.items.map((item, index) => (
                        <Preview
                          item={item}
                          key={`${item.court}-${item.proceeding}-${index}`}
                          onSelect={() => setChoice(item)}
                        />
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="rounded-lg bg-muted p-4 text-sm">{t("editorUi.none")}</p>
                ))}
            </div>
            <Button variant="link" className="px-0" onClick={() => lookup(true)}>
              {t("editorUi.manual")}
            </Button>
          </Card>
        </>
      )}
    </section>
  )
}

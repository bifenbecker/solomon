"use client"

import { useEffect, useRef, useState } from "react"
import { PencilLine, Plus } from "lucide-react"
import { useTranslations } from "next-intl"
import { validCompanyCode } from "@/entities/case/company"
import {
  parseParties,
  partiesLimit,
  partyRoleLabel,
  serializeParties,
  type Party,
} from "@/entities/case/parties"
import { editParty } from "@/entities/case/party-import"
import { lookupCompany } from "@/features/cases/company"
import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  Input,
  Label,
  SelectField,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@/shared/ui"
import { CompanyDetails, CompanyFields } from "./company"

const types = ["person", "fop", "company", "other"] as const
const roles = ["plaintiff", "defendant", "third", "other"] as const

type Selection = { type: Party["type"]; index?: number }

function PartyGroups({
  items,
  onEdit,
  onRefresh,
}: {
  items: Party[]
  onEdit?: (selection: Selection) => void
  onRefresh?: (code: string) => void
}) {
  const t = useTranslations("cases")
  const indexed = items.map((party, index) => ({ party, index }))
  return types.map((type) => {
    const group = indexed.filter(({ party }) => party.type === type)
    if (!group.length && !onEdit) return null
    const title = t(`partyGroups.${type}`)
    return (
      <section key={type} className="rounded-lg border px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h3 className="font-medium text-primary">
            {title} <span className="text-sm text-muted-foreground">{group.length}</span>
          </h3>
          {onEdit && (
            <Button
              id={`party-add-${type}`}
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`${t("partyUi.add")}: ${title}`}
              onClick={() => onEdit({ type })}
            >
              <Plus />
              {t("partyUi.add")}
            </Button>
          )}
        </div>
        {group.length ? (
          <ul className="divide-y">
            {group.map(({ party, index }) => {
              const { code } = party
              const details = (
                <span className="block min-w-0 flex-1 wrap-anywhere">
                  <span className="block">{party.name}</span>
                  <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    {partyRoleLabel(party, t)}
                    {party.dsa && <Badge variant="secondary">{t("fromRegistry")}</Badge>}
                  </span>
                </span>
              )
              return (
                <li key={index} className="py-1">
                  {onEdit ? (
                    <Button
                      id={`party-row-${index}`}
                      type="button"
                      variant="ghost"
                      className="w-full px-2 text-left text-base font-normal text-foreground"
                      onClick={() => onEdit({ type, index })}
                    >
                      <span className="sr-only">{t("edit")}:</span>
                      {details}
                      <PencilLine />
                    </Button>
                  ) : (
                    details
                  )}
                  {code && (
                    <CompanyDetails party={party} onRefresh={onRefresh && (() => onRefresh(code))} />
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("partyUi.empty")}</p>
        )}
      </section>
    )
  })
}

export function PartiesOverview({
  value,
  onRefresh,
}: {
  value: string
  onRefresh?: (code: string) => void
}) {
  const t = useTranslations("cases")
  const { legacy, items } = parseParties(value)
  if (!legacy && !items.length) return <p className="text-sm text-muted-foreground">{t("missing")}</p>
  return (
    <div className="space-y-2">
      {legacy && <p className="whitespace-pre-wrap wrap-anywhere">{legacy}</p>}
      <PartyGroups items={items} onRefresh={onRefresh} />
    </div>
  )
}

export function PartiesEditor({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  const t = useTranslations("cases")
  const data = parseParties(value)
  const { legacy, items } = data
  const [hasLegacy] = useState(Boolean(legacy))
  const [selection, setSelection] = useState<Selection | null>(null)
  return (
    <>
      {hasLegacy && (
        <Field>
          <Label htmlFor="parties-legacy">{t("partyUi.legacy")}</Label>
          <Textarea
            id="parties-legacy"
            value={legacy}
            spellCheck={false}
            autoComplete="off"
            maxLength={partiesLimit}
            onChange={(event) => onChange(serializeParties({ ...data, legacy: event.target.value }))}
          />
        </Field>
      )}
      <PartyGroups items={items} onEdit={setSelection} />
      {selection && (
        <PartyDialog
          initialType={selection.type}
          party={selection.index === undefined ? undefined : items[selection.index]}
          onClose={() => setSelection(null)}
          onSave={(party) => {
            const index = selection.index ?? items.length
            const serialized = editParty(data, index, party)
            if (party && serialized.length > partiesLimit) return false
            onChange(serialized)
            setSelection(null)
            const target = party ? `party-row-${index}` : `party-add-${selection.type}`
            requestAnimationFrame(() => document.getElementById(target)?.focus())
            return true
          }}
        />
      )}
    </>
  )
}

function PartyDialog({
  initialType,
  party,
  onClose,
  onSave,
}: {
  initialType: Party["type"]
  party?: Party
  onClose: () => void
  onSave: (party: Party | null) => boolean
}) {
  const t = useTranslations("cases")
  const firstInput = useRef<HTMLInputElement>(null)
  const [type, setType] = useState(initialType)
  const [code, setCode] = useState(party?.code ?? "")
  const [company, setCompany] = useState(party?.company)
  const [failed, setFailed] = useState(false)
  const [aliases, setAliases] = useState<Record<string, string | undefined>>({
    [code]: party?.name === party?.company?.name ? undefined : party?.name,
  })
  const aliasKey = validCompanyCode(code) ? code : ""
  const name = aliases[aliasKey] ?? company?.name ?? ""
  const invalid = type === "company" && !!code && !aliasKey
  const lookup = type === "company" && !invalid && !company && !failed ? code : ""
  useEffect(() => {
    if (!lookup) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const result = await lookupCompany(lookup)
        if (active) setCompany(result)
      } catch {
        if (active) setFailed(true)
      }
    }, 400)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [lookup])
  const [role, setRole] = useState<Party["role"]>(party?.role ?? "plaintiff")
  const [customRole, setCustomRole] = useState(party?.customRole ?? "")
  const [tooLong, setTooLong] = useState(false)
  const dirty =
    type !== initialType ||
    code !== (party?.code ?? "") ||
    company?.checkedAt !== party?.company?.checkedAt ||
    role !== (party?.role ?? "plaintiff") ||
    name !== (party?.name ?? "") ||
    customRole !== (party?.customRole ?? "")
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])
  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return
        if (dirty && !window.confirm(t("editorUi.discard"))) details.cancel()
        else onClose()
      }}
    >
      <DialogContent initialFocus={firstInput}>
        <DialogHeader>
          <DialogTitle>{t(party ? "partyUi.editTitle" : "partyUi.addTitle")}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault()
            event.stopPropagation()
            if (invalid) return
            const saved = onSave({
              type,
              name: name.trim(),
              role,
              ...(type === "company" && code && { code, company }),
              ...(role === "other" && { customRole: customRole.trim() }),
            })
            if (!saved) setTooLong(true)
          }}
        >
          <Field>
            <Label htmlFor="party-type">{t("partyUi.type")}</Label>
            <SelectField
              items={types.map((value) => ({ value, label: t(`partyTypes.${value}`) }))}
              value={type}
              onValueChange={setType}
            >
              <SelectTrigger id="party-type">
                <SelectValue />
              </SelectTrigger>
            </SelectField>
          </Field>
          {type === "company" && (
            <Field>
              <Label htmlFor="party-code">{t("companyUi.code")}</Label>
              <Input
                id="party-code"
                ref={firstInput}
                inputMode="numeric"
                value={code}
                aria-invalid={invalid}
                aria-describedby="party-code-status"
                onChange={(event) => {
                  const next = event.target.value.trim()
                  if (next === code) return
                  if (validCompanyCode(next) && aliases[""] !== undefined) {
                    setAliases({ ...aliases, [next]: aliases[""], "": undefined })
                  }
                  setCode(next)
                  setCompany(next === party?.code ? party.company : undefined)
                  setFailed(false)
                }}
              />
              <div id="party-code-status" aria-live="polite">
                {invalid ? (
                  <FieldError>{t("companyUi.invalid")}</FieldError>
                ) : (
                  <FieldDescription>
                    {failed
                      ? t("companyUi.failed")
                      : lookup
                        ? t("companyUi.loading")
                        : t("companyUi.help")}
                  </FieldDescription>
                )}
              </div>
              {failed && (
                <Button type="button" size="sm" variant="outline" onClick={() => setFailed(false)}>
                  {t("companyUi.refresh")}
                </Button>
              )}
            </Field>
          )}
          <Field>
            <Label htmlFor="party-name">{t(`partyNames.${type}`)}</Label>
            <Input
              id="party-name"
              ref={type === "company" ? undefined : firstInput}
              value={name}
              onChange={(event) => setAliases({ ...aliases, [aliasKey]: event.target.value })}
              required
              pattern=".*\S.*"
              maxLength={160}
              spellCheck={false}
            />
          </Field>
          <Field>
            <Label htmlFor="party-role">{t("partyUi.role")}</Label>
            <SelectField
              items={roles.map((value) => ({ value, label: t(`partyRoles.${value}`) }))}
              value={role}
              onValueChange={setRole}
            >
              <SelectTrigger id="party-role">
                <SelectValue />
              </SelectTrigger>
            </SelectField>
          </Field>
          {role === "other" && (
            <Field>
              <Label htmlFor="party-custom">{t("partyUi.custom")}</Label>
              <Input
                id="party-custom"
                required
                pattern=".*\S.*"
                maxLength={60}
                value={customRole}
                onChange={(event) => setCustomRole(event.target.value)}
              />
            </Field>
          )}
          {type === "company" && company && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-primary wrap-anywhere">
                {company.name}
                <span className="block font-normal text-muted-foreground">
                  {[company.director, company.address].filter(Boolean).join(" · ")}
                </span>
              </summary>
              <CompanyFields company={company} />
            </details>
          )}
          {tooLong && <FieldError>{t("partyUi.limit")}</FieldError>}
          <DialogFooter>
            {party && (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive sm:mr-auto"
                onClick={() => {
                  if (window.confirm(t("partyUi.confirm", { name: party.name }))) onSave(null)
                }}
              >
                {t("partyUi.remove")}
              </Button>
            )}
            <DialogClose render={<Button type="button" variant="outline" />}>{t("cancel")}</DialogClose>
            <Button type="submit" disabled={invalid}>
              {t("partyUi.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

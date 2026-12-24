"use client"

import { useEffect, useRef, useState } from "react"
import { PencilLine, Plus } from "lucide-react"
import { useTranslations } from "next-intl"
import { parseParties, serializeParties, type Party } from "@/entities/case/parties"
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  Input,
  Label,
  SelectField,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@/shared/ui"

const types = ["person", "fop", "company", "other"] as const
const roles = ["plaintiff", "defendant", "third", "other"] as const

type Selection = { type: Party["type"]; index?: number }

function PartyGroups({ items, onEdit }: { items: Party[]; onEdit?: (selection: Selection) => void }) {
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
              const details = (
                <span className="block min-w-0 flex-1 wrap-anywhere">
                  <span className="block">{party.name}</span>
                  <span className="block text-sm text-muted-foreground">
                    {party.role === "other" && party.customRole
                      ? party.customRole
                      : t(`partyRoles.${party.role}`)}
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

export function PartiesOverview({ value }: { value: string }) {
  const { legacy, items } = parseParties(value)
  return (
    <div className="space-y-2">
      {legacy && <p className="whitespace-pre-wrap wrap-anywhere">{legacy}</p>}
      <PartyGroups items={items} />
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
  const { legacy, items } = parseParties(value)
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
            maxLength={12000}
            onChange={(event) => onChange(serializeParties({ items, legacy: event.target.value }))}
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
            const next = [...items]
            const index = selection.index ?? items.length
            if (party) next[index] = party
            else next.splice(index, 1)
            const serialized = serializeParties({ legacy, items: next })
            if (party && serialized.length > 12000) return false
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
  const nameInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(party?.name ?? "")
  const [type, setType] = useState(initialType)
  const [role, setRole] = useState<Party["role"]>(party?.role ?? "plaintiff")
  const [customRole, setCustomRole] = useState(party?.customRole ?? "")
  const [tooLong, setTooLong] = useState(false)
  const dirty =
    type !== initialType ||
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
      <DialogContent initialFocus={nameInput}>
        <DialogHeader>
          <DialogTitle>{t(party ? "partyUi.editTitle" : "partyUi.addTitle")}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault()
            event.stopPropagation()
            const saved = onSave({
              type,
              name: name.trim(),
              role,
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
          <Field>
            <Label htmlFor="party-name">{t(`partyNames.${type}`)}</Label>
            <Input
              id="party-name"
              ref={nameInput}
              value={name}
              onChange={(event) => setName(event.target.value)}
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
            <Button type="submit">{t("partyUi.save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

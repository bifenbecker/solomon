"use client"

import { useMemo, useState } from "react"
import { useTranslations } from "next-intl"
import { parseParties, type Party } from "@/entities/case/parties"
import { Card, Input } from "@/shared/ui"
import { CompanyDetails } from "./company"

type Entry = { id: string; number: string; parties: string }
type Group = {
  key: string
  party: Party
  names: string[]
  links: { id: string; number: string; party: Party }[]
}

function groupCompanies(entries: Entry[]) {
  const groups = new Map<string, Group>()
  for (const { id, number, parties } of entries) {
    for (const [index, party] of parseParties(parties).items.entries()) {
      if (party.type !== "company") continue
      const key = party.code ?? `${id}:${index}`
      let group = groups.get(key)
      if (!group) {
        group = { key, party, names: [], links: [] }
        groups.set(key, group)
      }
      const previous = group.party.company
      if (
        party.company &&
        (!previous || Date.parse(party.company.checkedAt) > Date.parse(previous.checkedAt))
      ) {
        group.party = party
      }
      group.names.push(party.name, party.company?.name ?? "", party.company?.shortName ?? "")
      group.links.push({ id, number, party })
    }
  }
  return [...groups.values()]
}

export function CounterpartyList({
  entries,
  onOpen,
}: {
  entries: Entry[]
  onOpen: (id: string) => void
}) {
  const t = useTranslations()
  const [search, setSearch] = useState("")
  const groups = useMemo(() => groupCompanies(entries), [entries])
  const term = search.trim().toLocaleLowerCase()
  const matches = groups.filter(
    ({ party, names }) =>
      !term ||
      party.code?.includes(term) ||
      names.some((name) => name.toLocaleLowerCase().includes(term)),
  )
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <Input
        type="search"
        aria-label={t("shell.counterpartySearch")}
        placeholder={t("shell.counterpartySearch")}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {!matches.length && (
        <output className="text-sm text-muted-foreground">
          {t(term ? "shell.counterpartyNotFound" : "shell.counterpartyEmpty")}
        </output>
      )}
      {matches.map(({ key, party, links }) => (
        <Card key={key} className="wrap-anywhere">
          <h2 className="font-heading text-xl font-semibold text-primary">{party.name}</h2>
          <CompanyDetails party={party} />
          <ul className="mt-2 divide-y border-t">
            {links.map(({ id, number, party }, index) => (
              <li key={index}>
                <button
                  type="button"
                  className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 py-2 text-left text-sm text-primary hover:underline"
                  onClick={() => onOpen(id)}
                >
                  <span className="font-medium">№ {number}</span>
                  <span className="text-muted-foreground">
                    {party.role === "other" && party.customRole
                      ? party.customRole
                      : t(`cases.partyRoles.${party.role}`)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  )
}

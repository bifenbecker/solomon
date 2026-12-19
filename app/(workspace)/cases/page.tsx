import { CasesPage } from "@/_pages/cases"

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams
  return <CasesPage initialNumber={typeof q === "string" ? q : ""} />
}

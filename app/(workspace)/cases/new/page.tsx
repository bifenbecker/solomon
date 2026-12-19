import { CreateCasePage } from "@/_pages/cases"

export default async function Page({ searchParams }: { searchParams: Promise<{ number?: string }> }) {
  const { number } = await searchParams
  return <CreateCasePage initialNumber={typeof number === "string" ? number : ""} />
}

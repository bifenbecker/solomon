import { CasePage } from "@/_pages/cases"

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string }>
}) {
  const [{ id }, { tab }] = await Promise.all([params, searchParams])
  return <CasePage key={id} id={id} tab={tab} />
}

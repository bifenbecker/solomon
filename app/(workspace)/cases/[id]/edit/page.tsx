import { EditCasePage } from "@/_pages/cases"

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <EditCasePage key={id} id={id} />
}

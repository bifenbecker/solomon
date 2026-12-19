import { MaterialsPage } from "@/_pages/materials"

export default async function Documents({
  searchParams,
}: {
  searchParams: Promise<{ caseId?: string; clientId?: string }>
}) {
  const { caseId, clientId } = await searchParams
  return (
    <MaterialsPage
      mode="documents"
      caseId={typeof caseId === "string" ? caseId : undefined}
      clientId={typeof clientId === "string" ? clientId : undefined}
    />
  )
}

import { CalendarPage } from "@/_pages/calendar"

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; caseId?: string }>
}) {
  const { date, caseId } = await searchParams
  return <CalendarPage key={`${date}:${caseId}`} initialDate={date} caseId={caseId} />
}

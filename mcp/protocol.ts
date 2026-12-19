import { z } from "zod"

export const listCases = z.strictObject({
  number: z.string().trim().min(1).max(128).optional(),
})
export const listHearings = z.strictObject({ caseId: z.uuid() })
export const proposeEvent = listHearings.extend({
  kind: z.enum(["hearing", "deadline"]),
  startsAt: z.iso.datetime({ offset: true }).max(35),
})

export const callSchema = z.discriminatedUnion("tool", [
  listCases.extend({ tool: z.literal("list_cases") }),
  listHearings.extend({ tool: z.literal("list_hearings") }),
  proposeEvent.extend({ tool: z.literal("propose_event") }),
])

export const caseResult = z.strictObject({
  items: z.array(
    z.strictObject({
      caseId: z.uuid(),
      number: z.string(),
      court: z.string(),
      stage: z.string(),
    }),
  ),
})
export const hearingResult = z.strictObject({ dates: z.array(z.iso.datetime()) })
export const proposalResult = z.strictObject({ status: z.literal("pending") })

import { z } from "zod"

export function validCompanyCode(code: string) {
  return /^\d{8}$/.test(code) && code !== "00000000"
}

export const companyCode = z.string().refine(validCompanyCode)
export const company = z.strictObject({
  code: companyCode,
  name: z.string().trim().min(1),
  checkedAt: z.iso.datetime(),
  shortName: z.string().optional(),
  address: z.string().optional(),
  director: z.string().optional(),
  directorGen: z.string().optional(),
  kved: z.string().optional(),
  kvedNumber: z.string().optional(),
  inn: z.string().optional(),
  innDate: z.string().optional(),
  sourceDate: z.string().optional(),
})

export type Company = z.infer<typeof company>

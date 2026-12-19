import { z } from "zod"

const schema = z.object({
  APP_ORIGIN: z.url().refine((value) => {
    const url = new URL(value)
    return url.origin === value && (url.protocol === "https:" || url.hostname === "localhost")
  }),
  BETTER_AUTH_SECRET: z.string().min(32).optional(),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  S3_BUCKET: z.string().min(3),
  S3_REGION: z.string().min(1),
  S3_ENDPOINT: z.url(),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  MAX_FILE_BYTES: z.coerce.number().int().positive().max(52428800).default(20971520),
  CASE_STORAGE_BYTES: z.coerce.number().int().positive().safe().default(2147483648),
  MATERIALS_PER_WINDOW: z.coerce.number().int().positive().max(10000).default(300),
  VAPID_SUBJECT: z.string().regex(/^(mailto:|https:)/),
  VAPID_PRIVATE_KEY: z.string().min(32).optional(),
  VAPID_PUBLIC_KEY: z.string().min(64),
  TRASH_DAYS: z.coerce.number().int().positive().default(30),
})

function loadConfig() {
  const parsed = schema.safeParse(process.env)
  if (!parsed.success)
    throw new Error(`Invalid settings: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`)
  const env = parsed.data
  if (process.env.SOLOMON_WORKER === "1" ? !env.VAPID_PRIVATE_KEY : !env.BETTER_AUTH_SECRET)
    throw new Error("Missing runtime credentials")
  return {
    origin: env.APP_ORIGIN,
    databaseUrl: env.DATABASE_URL,
    authSecret: env.BETTER_AUTH_SECRET ?? "",
    s3: {
      endpoint: env.S3_ENDPOINT,
      bucket: env.S3_BUCKET,
      region: env.S3_REGION,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
    maxFileBytes: env.MAX_FILE_BYTES,
    caseStorageBytes: env.CASE_STORAGE_BYTES,
    materialsPerWindow: env.MATERIALS_PER_WINDOW,
    vapidPublicKey: env.VAPID_PUBLIC_KEY,
    vapidPrivateKey: env.VAPID_PRIVATE_KEY ?? "",
    vapidSubject: env.VAPID_SUBJECT,
    trashDays: env.TRASH_DAYS,
  }
}

export const config = loadConfig()

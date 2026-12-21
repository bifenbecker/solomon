import { z } from "zod"

const schema = z.object({
  APP_ORIGIN: z.url().refine((value) => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return (
      url.origin === value &&
      (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost"))
    )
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
  PUSH_QUIET_START: z.coerce.number().int().min(0).max(23).default(22),
  PUSH_QUIET_END: z.coerce.number().int().min(0).max(23).default(8),
  TRASH_DAYS: z.coerce.number().int().positive().default(30),
  REGISTRY_INTERVAL_MINUTES: z.coerce.number().int().min(15).max(1440).default(360),
  REGISTRY_COOLDOWN_MINUTES: z.coerce.number().int().min(5).max(1440).default(15),
  REGISTRY_DOWNLOAD_MB: z.coerce.number().int().min(1).max(4095).default(2048),
  REGISTRY_EXPANDED_MB: z.coerce.number().int().min(1).max(8192).default(8192),
  REGISTRY_TIMEOUT_MINUTES: z.coerce.number().int().min(5).max(180).default(90),
})

function loadConfig() {
  const parsed = schema.safeParse(
    Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== "")),
  )
  if (!parsed.success)
    throw new Error(`Invalid settings: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`)
  const env = parsed.data
  return {
    origin: env.APP_ORIGIN,
    databaseUrl: env.DATABASE_URL,
    authSecret: env.BETTER_AUTH_SECRET,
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
    vapidPrivateKey: env.VAPID_PRIVATE_KEY,
    vapidSubject: env.VAPID_SUBJECT,
    quietStart: env.PUSH_QUIET_START,
    quietEnd: env.PUSH_QUIET_END,
    trashDays: env.TRASH_DAYS,
    registry: {
      intervalMinutes: env.REGISTRY_INTERVAL_MINUTES,
      cooldownMinutes: env.REGISTRY_COOLDOWN_MINUTES,
      downloadBytes: env.REGISTRY_DOWNLOAD_MB * 1048576,
      expandedBytes: env.REGISTRY_EXPANDED_MB * 1048576,
      timeoutMs: env.REGISTRY_TIMEOUT_MINUTES * 60000,
    },
  }
}

let config: ReturnType<typeof loadConfig> | undefined

export function getConfig() {
  return (config ??= loadConfig())
}

export function getAuthSecret() {
  const { authSecret } = getConfig()
  if (!authSecret) throw new Error("Missing runtime credential: BETTER_AUTH_SECRET")
  return authSecret
}

export function getVapidPrivateKey() {
  const { vapidPrivateKey } = getConfig()
  if (!vapidPrivateKey) throw new Error("Missing runtime credential: VAPID_PRIVATE_KEY")
  return vapidPrivateKey
}

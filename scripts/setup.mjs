import { randomBytes } from "node:crypto"
import { writeFile } from "node:fs/promises"
import * as webpush from "web-push"

const secret = () => randomBytes(36).toString("base64url")
const vapid = webpush.generateVAPIDKeys()
const dbSecret = secret()
const runtimeSecret = secret()
const settings = {
  APP_ORIGIN: "http://localhost:3000",
  BETTER_AUTH_SECRET: secret(),
  DSA_PARTICIPANTS_KEY: randomBytes(32).toString("hex"),
  POSTGRES_PASSWORD: dbSecret,
  DB_RUNTIME_PASSWORD: runtimeSecret,
  MIGRATION_URL: `postgres://solomon:${dbSecret}@127.0.0.1:55432/solomon`,
  DATABASE_URL: `postgres://solomon_runtime:${runtimeSecret}@127.0.0.1:55432/solomon`,
  S3_BUCKET: "solomon",
  S3_REGION: "us-east-1",
  S3_ENDPOINT: "http://127.0.0.1:18333",
  S3_ACCESS_KEY_ID: secret(),
  S3_SECRET_ACCESS_KEY: secret(),
  VAPID_SUBJECT: "mailto:admin@example.invalid",
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
}
try {
  await writeFile(
    ".env",
    Object.entries(settings)
      .map(([k, v]) => `${k}=${v}\n`)
      .join(""),
    { flag: "wx", mode: 0o600 },
  )
} catch (error) {
  if (error.code !== "EEXIST") throw error
  process.stdout.write("Existing .env preserved\n")
}

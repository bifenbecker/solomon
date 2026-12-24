import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto"

const limit = 4096

export function participantCipher(secret = process.env.DSA_PARTICIPANTS_KEY) {
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) return
  const derive = (label: string) =>
    createHmac("sha256", Buffer.from(secret, "hex")).update(label).digest()
  const key = derive("dsa:encryption")
  const fingerprint = derive("dsa:change")
  return {
    version: derive("dsa:version").toString("hex"),
    seal(value: string, number: string, court: string, proceeding?: string) {
      if (!value.trim()) return null
      if (value.length > limit || Buffer.byteLength(value) > limit) return ""
      const context = Buffer.from(JSON.stringify([number, court, proceeding]))
      const digest = createHmac("sha256", fingerprint)
        .update(context)
        .update(value)
        .digest()
        .subarray(0, 18)
      const iv = randomBytes(12)
      const cipher = createCipheriv("aes-256-gcm", key, iv)
      cipher.setAAD(Buffer.concat([context, digest]))
      const data = Buffer.concat([cipher.update(value), cipher.final()])
      return Buffer.concat([digest, iv, cipher.getAuthTag(), data]).toString("base64")
    },
    open(data: Buffer, number: string, court: string, proceeding?: string) {
      if (data.length <= 46 || data.length > limit + 46) return
      const context = Buffer.from(JSON.stringify([number, court, proceeding]))
      const cipher = createDecipheriv("aes-256-gcm", key, data.subarray(18, 30))
      cipher.setAAD(Buffer.concat([context, data.subarray(0, 18)]))
      cipher.setAuthTag(data.subarray(30, 46))
      try {
        return Buffer.concat([cipher.update(data.subarray(46)), cipher.final()]).toString()
      } catch {
        return
      }
    },
  }
}

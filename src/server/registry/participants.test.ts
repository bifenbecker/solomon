import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { test } from "node:test"
import { participantCipher } from "./participants.ts"

test("randomizes ciphertext but keeps change detection scoped to the source case", () => {
  const cipher = participantCipher(randomBytes(32).toString("hex"))!
  const value = "Позивач: ТОВ «Приклад», відповідач: ОСОБА_1"
  const seal = (text: string, proceeding?: string) =>
    Buffer.from(cipher.seal(text, "1/2", "Суд", proceeding)!, "base64")
  const data = seal(value, "3")
  const again = seal(value, "3")
  assert.ok(!data.includes(value))
  assert.notDeepEqual(data, again)
  assert.deepEqual(data.subarray(0, 18), again.subarray(0, 18))
  assert.notDeepEqual(data.subarray(0, 18), seal(value + "а", "3").subarray(0, 18))
  assert.notDeepEqual(data.subarray(0, 18), seal(value).subarray(0, 18))
  assert.equal(cipher.open(data, "1/2", "Суд", "3"), value)
  assert.equal(cipher.open(data, "1/2", "Суд"), undefined)
  assert.equal(cipher.open(data, "1/2", "Суд", "4"), undefined)
  assert.equal(cipher.open(data, "1/2", "Інший суд", "3"), undefined)
  assert.equal(cipher.open(data, "1/3", "Суд", "3"), undefined)
  assert.equal(cipher.open(seal(value), "1/2", "Суд"), value)
  const other = participantCipher(randomBytes(32).toString("hex"))!
  assert.notEqual(other.version, cipher.version)
  assert.equal(other.open(data, "1/2", "Суд", "3"), undefined)
  for (const index of [0, 18, 30, 46]) {
    const changed = Buffer.from(data)
    changed[index] ^= 1
    assert.equal(cipher.open(changed, "1/2", "Суд", "3"), undefined)
  }
})

test("skips missing or malformed keys and never truncates an oversized participant", () => {
  assert.equal(participantCipher(""), undefined)
  assert.equal(participantCipher("z".repeat(64)), undefined)
  const cipher = participantCipher(randomBytes(32).toString("hex"))!
  assert.equal(cipher.seal("   ", "1", "court"), null)
  assert.equal(cipher.seal("я".repeat(2049), "1", "court"), "")
  assert.equal(cipher.open(Buffer.alloc(0), "1", "court"), undefined)
})

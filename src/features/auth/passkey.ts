import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser"
import { post } from "@/shared/api"
import { acceptOfflinePrf, offlinePrfInput } from "@/features/offline/prf"

export type Change = "add-key" | "remove-key" | "change-password"

export async function authenticate(purpose?: Change | "device" | "mcp-grant", password = "") {
  const [optionsJSON, { startAuthentication }] = await Promise.all([
    post<PublicKeyCredentialRequestOptionsJSON>("/api/auth/login-options"),
    import("@simplewebauthn/browser"),
  ])
  if (purpose && !optionsJSON.allowCredentials?.length) return password
  const response = await startAuthentication({ optionsJSON })
  if (purpose) {
    const proof = await post<{ id: string }>("/api/auth/confirm", { response, purpose })
    return proof.id
  }
  await post("/api/auth/login-key", { response })
  return ""
}

export function confirmDeviceChange(password = "") {
  return authenticate("device", password)
}

export async function addKey(password?: string, deviceId?: string) {
  const [optionsJSON, { startRegistration }] = await Promise.all([
    post<PublicKeyCredentialCreationOptionsJSON>("/api/auth/add-key", { password }),
    import("@simplewebauthn/browser"),
  ])
  if (deviceId)
    optionsJSON.extensions = { ...optionsJSON.extensions, prf: { eval: { first: offlinePrfInput() } } }
  const response = await startRegistration({ optionsJSON })
  const { prf, ...clientExtensionResults } = response.clientExtensionResults
  await post("/api/auth/save-key", { response: { ...response, clientExtensionResults } })
  const result = prf?.results?.first
  if (deviceId && result) acceptOfflinePrf(response.id, result, deviceId)
  return !!result
}

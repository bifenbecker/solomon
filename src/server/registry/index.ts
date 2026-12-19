export { syncCase, search, caseHistory, syncInput, ambiguities } from "./match.ts"
export { registryStatus, requestImport } from "./status.ts"

export async function runImport(): Promise<void> {
  const worker = await import("./import.ts")
  await worker.runImport()
}

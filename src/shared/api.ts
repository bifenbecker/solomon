import { accessHeaders, locked } from "./access"

export class ApiProblem extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly detail?: string,
    readonly field?: string,
  ) {
    super(code)
  }
}

export function problemDetail(reason: unknown, fallback: string) {
  return reason instanceof ApiProblem && reason.detail ? reason.detail : fallback
}

export function api<T>(path: string, init?: RequestInit): Promise<T>
export async function api(path: string, init?: RequestInit): Promise<unknown> {
  if (!path.startsWith("/api/")) throw new Error("invalid_path")
  const res = await fetch(path, {
    ...init,
    headers: accessHeaders(init?.headers),
    credentials: "same-origin",
    mode: "same-origin",
    referrerPolicy: "strict-origin",
    cache: "no-store",
    redirect: "error",
  })
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => null)
    const problem = data && typeof data === "object" ? (data as Record<string, unknown>) : {}
    const key = problem.code ?? problem.error
    const code = typeof key === "string" ? key : "request_failed"
    if (res.status === 423 && path !== "/api/access") locked()
    if (res.status === 401 || code === "device_required")
      window.dispatchEvent(new CustomEvent("solomon:expired"))
    throw new ApiProblem(
      code,
      res.status,
      typeof problem.detail === "string" ? problem.detail : undefined,
      typeof problem.field === "string" ? problem.field : undefined,
    )
  }
  return res.status === 204 ? undefined : res.json()
}
export function post<T>(path: string, data: unknown = {}, method = "POST"): Promise<T> {
  return api<T>(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
}

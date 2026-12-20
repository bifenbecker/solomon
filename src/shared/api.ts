export function api<T>(path: string, init?: RequestInit): Promise<T>
export async function api(path: string, init?: RequestInit): Promise<unknown> {
  if (!path.startsWith("/api/")) throw new Error("invalid_path")
  const res = await fetch(path, {
    ...init,
    credentials: "same-origin",
    mode: "same-origin",
    referrerPolicy: "strict-origin",
    cache: "no-store",
    redirect: "error",
  })
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => null)
    const code =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : "request_failed"
    if (res.status === 401 || code === "device_required")
      window.dispatchEvent(new CustomEvent("solomon:expired"))
    throw new Error(code)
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

"use client"

import { useEffect, useState, type FormEvent } from "react"
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query"
import { Copy, KeyRound, Search } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import type { CaseItem } from "@/entities/case"
import { authenticate } from "@/features/auth/passkey"
import { api, post, problemDetail } from "@/shared/api"
import { useActor } from "@/shared/session"
import {
  Button,
  Card,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  ListSkeleton,
  Skeleton,
} from "@/shared/ui"

import { caseDetails, caseLabel, type CaseSummary } from "./case"

export function GrantForm() {
  const t = useTranslations("mcp")
  const actor = useActor()
  const client = useQueryClient()
  const [number, setNumber] = useState("")
  const [selected, setSelected] = useState<CaseSummary[]>([])
  const [minutes, setMinutes] = useState("15")
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const keys = useQuery({
    queryKey: ["auth", "passkeys"],
    queryFn: () => api<{ id: string }[]>("/api/auth/passkeys"),
  })
  const cases = useInfiniteQuery({
    queryKey: ["cases", "mcp", actor.id, number],
    initialPageParam: "",
    queryFn: async ({ pageParam, signal }) => {
      const params = new URLSearchParams({ q: number, cursor: pageParam, limit: "20", sort: "number" })
      const page = await api<{ items: CaseItem[]; nextCursor: string | null }>(`/api/cases?${params}`, {
        signal,
      })
      return {
        items: page.items
          .filter((item) => item.role !== "client")
          .map(({ id, number, court, proceeding }) => ({ caseId: id, number, court, proceeding })),
        nextCursor: page.nextCursor,
      }
    },
    getNextPageParam: (page) => page.nextCursor,
  })
  const choices = cases.data?.pages.flatMap((page) => page.items) ?? []

  useEffect(() => {
    if (!token) return
    const timer = window.setTimeout(() => setToken(""), 60000)
    return () => window.clearTimeout(timer)
  }, [token])

  async function grant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected.length || busy || !keys.data) return
    const form = event.currentTarget
    setBusy(true)
    setError("")
    try {
      const password = keys.data.length
        ? await authenticate("mcp-grant")
        : String(new FormData(form).get("password") ?? "")
      form.reset()
      const result = await post<{ token: string }>("/api/mcp", {
        action: "grant",
        caseIds: selected.map((item) => item.caseId),
        minutes: Number(minutes),
        password,
      })
      setToken(result.token)
      setSelected([])
      void client.invalidateQueries({ queryKey: ["mcp"] })
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : ""
      const confirmationFailed =
        code === "confirmation_failed" || code === "invalid_passkey" || reason instanceof DOMException
      if (confirmationFailed) void keys.refetch()
      const message = problemDetail(reason, t(confirmationFailed ? "confirmFailed" : "grantFailed"))
      setError(message)
      toast.error(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-4 sm:p-5">
      <h2 className="font-heading text-xl font-semibold text-primary">{t("new")}</h2>
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          setNumber(String(new FormData(event.currentTarget).get("number") ?? ""))
        }}
      >
        <Field className="flex-1">
          <Label htmlFor="mcp-number">{t("number")}</Label>
          <Input
            id="mcp-number"
            type="search"
            name="number"
            maxLength={128}
            placeholder={t("numberHint")}
            onChange={(event) => {
              if (!event.target.value) setNumber("")
            }}
          />
        </Field>
        <Button type="submit" variant="outline" size="icon" aria-label={t("search")}>
          <Search aria-hidden="true" />
        </Button>
      </form>
      <fieldset className="min-w-0" disabled={busy}>
        <legend className="mb-2 text-sm text-muted-foreground">{t("select")}</legend>
        <div className="max-h-64 divide-y overflow-y-auto rounded-lg border px-3">
          {cases.isPending && <ListSkeleton variant="cases" />}
          {cases.isSuccess && !choices.length && !cases.hasNextPage && (
            <p className="py-4 text-sm text-muted-foreground">{t("emptyCases")}</p>
          )}
          {choices.map((item) => {
            const checked = selected.some((choice) => choice.caseId === item.caseId)
            return (
              <label key={item.caseId} className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-primary"
                  checked={checked}
                  disabled={!checked && selected.length >= 20}
                  onChange={() =>
                    setSelected(
                      checked
                        ? selected.filter((choice) => choice.caseId !== item.caseId)
                        : [...selected, item],
                    )
                  }
                />
                <span className="min-w-0 font-medium wrap-anywhere text-primary">
                  {item.number}
                  <span className="block text-sm font-normal text-muted-foreground">
                    {caseDetails(item)}
                  </span>
                </span>
              </label>
            )
          })}
          {cases.isError && <FieldError>{t("loadError")}</FieldError>}
          {cases.isError || cases.hasNextPage ? (
            <Button
              className="w-full"
              variant="ghost"
              disabled={cases.isFetching}
              onClick={() => (cases.isError ? cases.refetch() : cases.fetchNextPage())}
            >
              {cases.isError ? t("retry") : t("more")}
            </Button>
          ) : null}
        </div>
      </fieldset>
      {!!selected.length && (
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-sm wrap-anywhere" aria-live="polite">
            {t("selected", { count: selected.length })}: {selected.map(caseLabel).join("; ")}
          </span>
          <Button variant="link" disabled={busy} onClick={() => setSelected([])}>
            {t("clear")}
          </Button>
        </div>
      )}
      <Field>
        <Label htmlFor="mcp-ttl">{t("duration")}</Label>
        <Select value={minutes} onValueChange={setMinutes} disabled={busy}>
          <SelectTrigger id="mcp-ttl">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {["15", "30", "60"].map((value) => (
              <SelectItem key={value} value={value}>
                {t("minutes", { value })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <form className="space-y-4" onSubmit={grant}>
        {keys.isError ? (
          <FieldError>
            {t("loadError")}{" "}
            <Button type="button" variant="link" onClick={() => keys.refetch()}>
              {t("retry")}
            </Button>
          </FieldError>
        ) : keys.isPending ? (
          <Skeleton className="h-11" />
        ) : keys.data.length ? (
          <p className="text-sm text-muted-foreground">{t("passkey")}</p>
        ) : (
          <Field>
            <Label htmlFor="mcp-password">{t("password")}</Label>
            <Input
              required
              type="password"
              id="mcp-password"
              name="password"
              autoComplete="current-password"
              maxLength={128}
            />
          </Field>
        )}
        <FieldError>{error}</FieldError>
        <Button
          type="submit"
          className="w-full"
          disabled={!selected.length || busy || cases.isError || !keys.isSuccess}
        >
          <KeyRound aria-hidden="true" />
          {t("grant")}
        </Button>
      </form>
      <Dialog
        open={!!token}
        onOpenChange={(open) => {
          if (!open) setToken("")
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("issued")}</DialogTitle>
            <DialogDescription>{t("secret")}</DialogDescription>
          </DialogHeader>
          <Field>
            <Label htmlFor="mcp-token">SOLOMON_MCP_TOKEN</Label>
            <Input
              id="mcp-token"
              autoComplete="off"
              readOnly
              value={token}
              spellCheck={false}
              onFocus={(event) => event.currentTarget.select()}
            />
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t("close")}</Button>
            </DialogClose>
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(token)
                  toast.success(t("copied"))
                } catch {
                  toast.error(t("copyFailed"))
                }
              }}
            >
              <Copy aria-hidden="true" />
              {t("copy")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

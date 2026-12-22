"use client"

import { ArrowRight, Fingerprint, LoaderCircle } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { useEffect, useRef, useState } from "react"
import { useController, useForm } from "react-hook-form"
import { toast } from "sonner"
import { api, ApiProblem, post } from "@/shared/api"
import { continueTo } from "@/shared/access"
import { readSession, writeSession, type SessionState } from "@/shared/session"
import { AppToaster } from "@/shared/ui/app-toaster"
import { Button, buttonVariants } from "@/shared/ui/button"
import { Field, FieldDescription, FieldError, Input, Label } from "@/shared/ui/field"
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/shared/ui/input-group"
import { authenticate } from "./passkey"
import { PasswordInput } from "./password"
import { formatPhone, phoneValue, resolvePhone } from "./phone"

type Fields = {
  firstName: string
  lastName: string
  phone: string
  password: string
  consent: boolean
  recoveryMode: "backup" | "strict"
}

const trim = (value: string) => value.trim()
const authErrors: Record<string, string> = {
  invalid_login: "badLogin",
  invalid_passkey: "keyError",
  registration_failed: "registrationFailed",
  rate_limit: "limit",
}

export function AuthForm({ registering, invited }: { registering: boolean; invited: boolean }) {
  const t = useTranslations("auth")
  const locale = useLocale()
  const [action, setAction] = useState<"idle" | "passkey" | "login">("idle")
  const [error, setError] = useState<{ key: string; detail?: string; locale: string }>()
  const [offerLogin, setOfferLogin] = useState(false)
  const [destination, setDestination] = useState("")
  const international = useRef<"prefix" | "number" | null>(null)
  const {
    register,
    control,
    handleSubmit,
    getValues,
    setValue,
    clearErrors,
    setError: setFieldError,
    formState: { errors, isSubmitting },
  } = useForm<Fields>({ mode: "onChange" })
  const { field: phoneField } = useController({
    control,
    name: "phone",
    defaultValue: "",
    rules: {
      required: "badPhone",
      validate: async (value) => {
        const result = await resolvePhone(value)
        return result === "badPhone" || result === "ambiguousPhone" ? result : true
      },
    },
  })
  const busy = action !== "idle" || isSubmitting || !!destination
  useEffect(() => {
    toast.dismiss("auth")
  }, [locale])
  function report(fallback: string, reason?: unknown) {
    const problem = reason instanceof ApiProblem ? reason : undefined
    const key = (problem && authErrors[problem.code]) || fallback
    setError({ key, detail: problem?.detail, locale })
    toast.error(problem?.detail ?? t(key), { id: "auth" })
  }
  async function enter(created: boolean) {
    const session = await api<SessionState>("/api/me")
    if (session.status === "guest" || session.status === "locked") {
      setOfferLogin(registering)
      report("cookies")
      return
    }
    await import("../offline/storage")
      .then(({ clearOtherDevice }) => clearOtherDevice(session.actor?.deviceId))
      .catch(() => undefined)
    const next =
      session.status === "device_required"
        ? "/devices"
        : readSession("solomon-invite")
          ? "/invite"
          : session.actor.lawyer
            ? "/"
            : "/cases"
    setDestination(next)
    toast.success(t(created ? "created" : "signedIn"), { id: "auth" })
    continueTo(next)
    window.location.replace(next)
  }
  async function submit(values: Fields, create: boolean) {
    setError(undefined)
    toast.dismiss("auth")
    try {
      const phone = await resolvePhone(values.phone)
      if (phone === "badPhone" || phone === "ambiguousPhone") {
        setFieldError("phone", { message: phone }, { shouldFocus: true })
        toast.error(t(phone), { id: "auth" })
        return
      }
      if (create) {
        await post("/api/auth/register", { ...values, phone, invited })
        writeSession("solomon-new-account", "1")
      } else await post("/api/auth/login", { phone, password: values.password })
      await enter(create)
    } catch (reason) {
      const problem = reason instanceof ApiProblem ? reason : undefined
      if (create)
        setOfferLogin(!problem || problem.code === "registration_failed" || problem.status >= 500)
      if (problem?.field === "phone") {
        setFieldError("phone", { message: "badPhone" }, { shouldFocus: true })
        toast.error(t("badPhone"), { id: "auth" })
        return
      }
      report(create ? "uncertain" : "unavailable", problem)
    }
  }
  async function loginExisting() {
    setAction("login")
    clearErrors()
    try {
      const values = getValues()
      if (!values.password) {
        setFieldError("password", { message: "required" }, { shouldFocus: true })
        return
      }
      await submit(values, false)
    } finally {
      setAction("idle")
    }
  }
  const submitForm = handleSubmit(
    (values) => submit(values, registering),
    (invalid) => {
      setError(undefined)
      const first = Object.values(invalid)[0]?.message
      toast.error(t("checkFields"), { description: first && t(first), id: "auth" })
    },
  )
  async function signInWithKey() {
    setError(undefined)
    setAction("passkey")
    try {
      await authenticate()
      await enter(false)
    } catch (reason) {
      report("keyError", reason)
    } finally {
      setAction("idle")
    }
  }
  return (
    <div className="@container mt-6 wrap-anywhere">
      <AppToaster />
      {!registering && (
        <>
          <Button
            type="button"
            size="lg"
            className="w-full bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/85"
            disabled={busy}
            onClick={signInWithKey}
          >
            {action === "passkey" ? (
              <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
            ) : (
              <Fingerprint aria-hidden="true" className="size-5" />
            )}
            {t(action === "passkey" ? "working" : "keyLogin")}
          </Button>
          <div className="my-5 flex items-center gap-3 text-sm text-muted-foreground before:flex-1 before:border-t after:flex-1 after:border-t">
            {t("or")}
          </div>
        </>
      )}
      <form
        method="post"
        className="space-y-4 [&_input]:transition-none"
        onSubmitCapture={(event) => {
          const phone = event.currentTarget.elements.namedItem("phone")
          if (phone instanceof HTMLInputElement) {
            const value = phoneValue(phone.value, !!international.current)
            if (value !== getValues("phone")) setValue("phone", value)
          }
        }}
        onSubmit={submitForm}
        noValidate
        aria-busy={busy}
      >
        {registering && (
          <div className="grid grid-cols-1 gap-4 @xs:grid-cols-2">
            {(["firstName", "lastName"] as const).map((field) => (
              <Field key={field}>
                <Label htmlFor={field}>{t(field)}</Label>
                <Input
                  required
                  id={field}
                  autoComplete={field === "firstName" ? "given-name" : "family-name"}
                  maxLength={64}
                  aria-invalid={!!errors[field]}
                  aria-describedby={`${field}-error`}
                  {...register(field, {
                    setValueAs: trim,
                    required: "required",
                    pattern: { value: /^[^\p{C}]+$/u, message: "required" },
                    maxLength: { value: 64, message: "required" },
                  })}
                />
                <FieldError id={`${field}-error`}>
                  {errors[field]?.message && t(errors[field].message)}
                </FieldError>
              </Field>
            ))}
          </div>
        )}
        <Field>
          <Label htmlFor="phone">{t("phone")}</Label>
          <InputGroup>
            <InputGroupInput
              name={phoneField.name}
              ref={phoneField.ref}
              onBlur={async (event) => {
                phoneField.onBlur()
                const input = event.currentTarget
                const value = phoneValue(input.value, !!international.current)
                if (!/^[3-9]\d{8}$/.test(value)) return
                const resolved = await resolvePhone(value)
                if (
                  resolved !== `+380${value}` ||
                  input.matches(":focus") ||
                  value !== phoneValue(input.value, !!international.current)
                )
                  return
                input.value = resolved
                formatPhone(input)
                phoneField.onChange(resolved)
              }}
              onFocus={(event) => {
                const input = event.currentTarget
                if (/^\s*(\+|00)/.test(input.value)) international.current = "number"
                formatPhone(input)
              }}
              onPaste={(event) => {
                const input = event.currentTarget
                if (input.selectionStart === 0 && input.selectionEnd === input.value.length)
                  international.current = null
              }}
              onChange={(event) => {
                const input = event.currentTarget
                const edit = event.nativeEvent
                if (
                  !input.value ||
                  input.value.startsWith("0") ||
                  (international.current === "number" &&
                    edit instanceof InputEvent &&
                    edit.data === input.value)
                )
                  international.current = null
                if (/^\s*(\+|00)/.test(input.value)) international.current = "prefix"
                formatPhone(input, event.nativeEvent)
                if (international.current && input.value) international.current = "number"
                phoneField.onChange(phoneValue(input.value, !!international.current))
              }}
              required
              id="phone"
              type="tel"
              inputMode="tel"
              maxLength={40}
              autoComplete={registering ? "tel" : "username"}
              placeholder="380 67 123 4567"
              aria-invalid={!!errors.phone}
              aria-describedby={errors.phone ? "phone-error" : "phone-hint"}
            />
            <InputGroupAddon>
              <InputGroupText>+</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
          {!errors.phone && <FieldDescription id="phone-hint">{t("phoneHint")}</FieldDescription>}
          <FieldError id="phone-error">{errors.phone?.message && t(errors.phone.message)}</FieldError>
        </Field>
        <Field>
          <Label htmlFor="password">{t("password")}</Label>
          <PasswordInput
            id="password"
            autoComplete={registering ? "new-password" : "current-password"}
            placeholder={registering ? t("passwordHint") : undefined}
            aria-invalid={!!errors.password}
            aria-describedby="password-error"
            {...register("password", {
              required: registering ? "passwordHint" : "required",
              minLength: { value: registering ? 12 : 1, message: "passwordHint" },
              maxLength: { value: 128, message: "passwordHint" },
            })}
          />
          <FieldError id="password-error">
            {errors.password?.message && t(errors.password.message)}
          </FieldError>
        </Field>
        {registering ? (
          <Field>
            <fieldset disabled={busy} className="min-w-0 space-y-2 pb-3">
              <legend className="mb-2 font-semibold text-primary">{t("mode")}</legend>
              {(["backup", "strict"] as const).map((mode) => (
                <label
                  key={mode}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm has-checked:border-primary has-checked:bg-muted"
                >
                  <input
                    type="radio"
                    required
                    value={mode}
                    defaultChecked={mode === "backup"}
                    className="mt-0.5 size-5 shrink-0 accent-primary"
                    {...register("recoveryMode")}
                  />
                  <span>
                    <span className="block font-medium">{t(mode)}</span>
                    <span className="mt-1 block text-muted-foreground">{t(`${mode}Help`)}</span>
                  </span>
                </label>
              ))}
              <p className="text-sm text-muted-foreground">{t("modeFixed")}</p>
            </fieldset>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-5">
              <input
                required
                type="checkbox"
                className="size-5 shrink-0 accent-primary"
                aria-invalid={!!errors.consent}
                aria-describedby="consent-error"
                {...register("consent", { required: "requireConsent" })}
              />
              {t("consent")}
            </label>
            <FieldError id="consent-error">
              {errors.consent?.message && t(errors.consent.message)}
            </FieldError>
          </Field>
        ) : (
          <details className="-my-1 text-sm">
            <summary className="w-fit cursor-pointer py-3 font-medium text-primary underline-offset-4 hover:underline">
              {t("forgot")}
            </summary>
            <p className="pb-3 leading-relaxed text-muted-foreground">{t("recovery")}</p>
          </details>
        )}
        <FieldError>{error && ((error.locale === locale && error.detail) || t(error.key))}</FieldError>
        {offerLogin && !destination && (
          <Button type="button" className="w-full" disabled={busy} onClick={loginExisting}>
            {t(action === "login" ? "working" : "loginNow")}
          </Button>
        )}
        {destination && (
          <a href={destination} className={buttonVariants({ className: "w-full" })}>
            {t("continue")}
          </a>
        )}
        <Button
          type="submit"
          variant={offerLogin ? "outline" : "default"}
          className="w-full"
          disabled={busy}
          size="lg"
        >
          {t(isSubmitting ? "working" : registering ? "create" : "login")}
          {isSubmitting ? (
            <LoaderCircle className="size-5 motion-safe:animate-spin" aria-hidden="true" />
          ) : (
            <ArrowRight className="size-5" aria-hidden="true" />
          )}
        </Button>
      </form>
    </div>
  )
}

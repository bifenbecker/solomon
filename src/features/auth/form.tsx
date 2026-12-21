"use client"

import { parsePhoneNumberFromString } from "libphonenumber-js/max"
import { ArrowRight, Fingerprint, LoaderCircle } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { toast } from "sonner"
import { api, ApiProblem, post } from "@/shared/api"
import { writeSession } from "@/shared/session"
import { AppToaster } from "@/shared/ui/app-toaster"
import { Button } from "@/shared/ui/button"
import { Field, FieldError, Input, Label } from "@/shared/ui/field"
import { authenticate } from "./passkey"
import { PasswordInput } from "./password"

type Fields = {
  firstName: string
  lastName: string
  phone: string
  password: string
  consent: boolean
  recoveryMode: "backup" | "strict"
}

const trim = (value: string) => value.trim()

function validPhone(raw: string) {
  const parsed = parsePhoneNumberFromString(raw, { defaultCountry: "UA", extract: false })
  return parsed?.isValid() && !parsed.ext
}

function formatPhone(input: HTMLInputElement, event: Event) {
  const raw = input.value
  if (!/^\+?[\d ()-]*$/.test(raw)) return
  const pos = input.selectionStart ?? raw.length
  const digits = raw.replace(/\D/g, "")
  const plus = raw.startsWith("+")
  const prefix = digits.startsWith("380") ? "380" : ""
  if (plus && !prefix) return
  const local = digits.slice(prefix.length)
  const parts = local.match(
    local.startsWith("0")
      ? /^(\d{1,3})(\d{0,3})(\d{0,2})(\d{0,2})$/
      : /^(\d{1,2})(\d{0,3})(\d{0,2})(\d{0,2})$/,
  )
  if (!parts && local) return
  const value = (plus ? "+" : "") + [prefix, ...(parts?.slice(1) ?? [])].filter(Boolean).join(" ")
  if (value === raw) return
  let count = raw.slice(0, pos).replace(/[^\d+]/g, "").length
  let caret = 0
  while (count && caret < value.length) if (value[caret++] !== " ") count--
  if (event instanceof InputEvent && event.inputType === "deleteContentForward" && value[caret] === " ")
    caret++
  input.value = value
  input.setSelectionRange(caret, caret)
}

export function AuthForm({ registering, invited }: { registering: boolean; invited: boolean }) {
  const t = useTranslations("auth")
  const [keyBusy, setKeyBusy] = useState(false)
  const [error, setError] = useState("")
  const [offerLogin, setOfferLogin] = useState(false)
  const [loginBusy, setLoginBusy] = useState(false)
  const [destination, setDestination] = useState("")
  const {
    register,
    handleSubmit,
    getValues,
    clearErrors,
    trigger,
    setError: setFieldError,
    formState: { errors, isSubmitting },
  } = useForm<Fields>({ reValidateMode: "onChange" })
  const busy = keyBusy || loginBusy || isSubmitting || !!destination
  function report(message: string) {
    setError(message)
    toast.error(message, { id: "auth" })
  }
  async function enter(created: boolean) {
    const session = await api<{ actor: unknown; deviceRequired?: boolean }>("/api/me")
    if (!session.actor && !session.deviceRequired) {
      setOfferLogin(registering)
      report(t("cookies"))
      return
    }
    const next = session.deviceRequired ? "/devices" : "/"
    setDestination(next)
    toast.success(t(created ? "created" : "signedIn"), { id: "auth" })
    window.location.replace(next)
  }
  async function submit(values: Fields, create: boolean) {
    setError("")
    toast.dismiss("auth")
    try {
      if (create) {
        await post("/api/auth/register", { ...values, invited })
        writeSession("solomon-new-account", "1")
      } else await post("/api/auth/login", { phone: values.phone, password: values.password })
      await enter(create)
    } catch (reason) {
      const problem = reason instanceof ApiProblem ? reason : undefined
      if (create)
        setOfferLogin(!problem || problem.code === "registration_failed" || problem.status >= 500)
      if (problem?.field === "phone") {
        setFieldError("phone", { message: t("badPhone") }, { shouldFocus: true })
        toast.error(t("badPhone"), { id: "auth" })
        return
      }
      report(problem?.detail ?? t(create ? "uncertain" : "unavailable"))
    }
  }
  async function loginExisting() {
    setLoginBusy(true)
    clearErrors()
    try {
      if (!(await trigger("phone", { shouldFocus: true }))) return
      const values = getValues()
      if (!values.password) {
        setFieldError("password", { message: t("required") }, { shouldFocus: true })
        return
      }
      await submit(values, false)
    } finally {
      setLoginBusy(false)
    }
  }
  const submitForm = handleSubmit(
    (values) => submit(values, registering),
    (invalid) => {
      setError("")
      toast.error(t("checkFields"), { description: Object.values(invalid)[0]?.message, id: "auth" })
    },
  )
  async function signInWithKey() {
    setError("")
    setKeyBusy(true)
    try {
      await authenticate()
      await enter(false)
    } catch (reason) {
      report(reason instanceof ApiProblem && reason.detail ? reason.detail : t("keyError"))
    } finally {
      setKeyBusy(false)
    }
  }
  return (
    <div className="mt-6">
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
            {keyBusy ? (
              <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
            ) : (
              <Fingerprint aria-hidden="true" className="size-5" />
            )}
            {t(keyBusy ? "working" : "keyLogin")}
          </Button>
          <div className="my-5 flex items-center gap-3 text-sm text-muted-foreground before:flex-1 before:border-t after:flex-1 after:border-t">
            {t("or")}
          </div>
        </>
      )}
      <form
        method="post"
        className="space-y-4 [&_input]:transition-none"
        onSubmit={submitForm}
        noValidate
        aria-busy={busy}
      >
        {registering && (
          <div className="grid gap-4 min-[420px]:grid-cols-2">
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
                    required: t("required"),
                    pattern: { value: /^[^\p{C}]+$/u, message: t("required") },
                    maxLength: { value: 64, message: t("required") },
                  })}
                />
                <FieldError id={`${field}-error`}>{errors[field]?.message}</FieldError>
              </Field>
            ))}
          </div>
        )}
        <Field>
          <Label htmlFor="phone">{t("phone")}</Label>
          <Input
            {...register("phone", {
              setValueAs: trim,
              required: t("badPhone"),
              pattern: { value: /^\+?[\d ()-]+$/, message: t("badPhone") },
              maxLength: { value: 40, message: t("badPhone") },
              validate: (value) => validPhone(value) || t("badPhone"),
            })}
            onInput={(event) => formatPhone(event.currentTarget, event.nativeEvent)}
            required
            id="phone"
            type="tel"
            maxLength={40}
            autoComplete={registering ? "tel" : "username"}
            placeholder="067 123 45 67"
            aria-invalid={!!errors.phone}
            aria-describedby={errors.phone ? "phone-error" : undefined}
          />
          <FieldError id="phone-error">{errors.phone?.message}</FieldError>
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
              required: t(registering ? "passwordHint" : "required"),
              minLength: { value: registering ? 12 : 1, message: t("passwordHint") },
              maxLength: { value: 128, message: t("passwordHint") },
            })}
          />
          <FieldError id="password-error">{errors.password?.message}</FieldError>
        </Field>
        {registering ? (
          <Field>
            <fieldset disabled={busy} className="space-y-2 pb-3">
              <legend className="mb-2 font-semibold text-primary">{t("mode")}</legend>
              {(["backup", "strict"] as const).map((mode) => (
                <label
                  key={mode}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm has-checked:border-primary has-checked:bg-muted"
                >
                  <input
                    type="radio"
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
                {...register("consent", { required: t("requireConsent") })}
              />
              {t("consent")}
            </label>
            <FieldError id="consent-error">{errors.consent?.message}</FieldError>
          </Field>
        ) : (
          <details className="-my-1 text-sm">
            <summary className="w-fit cursor-pointer py-3 font-medium text-primary underline-offset-4 hover:underline">
              {t("forgot")}
            </summary>
            <p className="pb-3 leading-relaxed text-muted-foreground">{t("recovery")}</p>
          </details>
        )}
        <FieldError>{error}</FieldError>
        {offerLogin && !destination && (
          <Button type="button" className="w-full" disabled={busy} onClick={loginExisting}>
            {t(loginBusy ? "working" : "loginNow")}
          </Button>
        )}
        {destination && (
          <Button asChild className="w-full">
            <a href={destination}>{t("continue")}</a>
          </Button>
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

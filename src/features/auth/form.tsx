"use client"

import { ArrowRight, Fingerprint, LoaderCircle } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { post } from "@/shared/api"
import { writeSession } from "@/shared/session"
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
}

const trim = (value: string) => value.trim()

export function AuthForm({ registering, invited }: { registering: boolean; invited: boolean }) {
  const t = useTranslations("auth")
  const [keyBusy, setKeyBusy] = useState(false)
  const [error, setError] = useState("")
  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors, isSubmitting },
  } = useForm<Fields>()
  const busy = keyBusy || isSubmitting
  const submit = handleSubmit(async (values) => {
    setError("")
    try {
      if (registering) {
        await post("/api/auth/register", { ...values, invited })
        writeSession("solomon-new-account", "1")
      } else await post("/api/auth/login", { phone: values.phone, password: values.password })
      window.location.assign("/")
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : ""
      if (code === "invalid_input")
        setFieldError("phone", { message: t("badPhone") }, { shouldFocus: true })
      else
        setError(
          t(
            code === "invalid_login"
              ? "badLogin"
              : code === "registration_failed"
                ? "registrationFailed"
                : code === "rate_limit"
                  ? "limit"
                  : "unavailable",
          ),
        )
    }
  })
  async function signInWithKey() {
    setError("")
    setKeyBusy(true)
    try {
      await authenticate()
      window.location.assign("/")
    } catch (reason) {
      setError(t(reason instanceof Error && reason.message === "rate_limit" ? "limit" : "keyError"))
    } finally {
      setKeyBusy(false)
    }
  }
  return (
    <div className="mt-6">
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
              <LoaderCircle aria-hidden="true" className="size-5 animate-spin" />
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
      <form method="post" className="space-y-4" onSubmit={submit} noValidate aria-busy={busy}>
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
            })}
            required
            id="phone"
            type="tel"
            autoComplete={registering ? "tel" : "username"}
            placeholder="+380 67 123 45 67"
            aria-invalid={!!errors.phone}
            aria-describedby="phone-error"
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
        <Button type="submit" className="w-full" disabled={busy} size="lg">
          {t(isSubmitting ? "working" : registering ? "create" : "login")}
          {isSubmitting ? (
            <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowRight className="size-5" aria-hidden="true" />
          )}
        </Button>
      </form>
    </div>
  )
}

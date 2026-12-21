"use client"

import { useState, type ComponentProps } from "react"
import { Eye, EyeOff } from "lucide-react"
import { useTranslations } from "next-intl"
import { FieldError } from "@/shared/ui/field"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/shared/ui/input-group"

export function PasswordInput(props: ComponentProps<"input">) {
  const t = useTranslations("common")
  const [visible, setVisible] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const errorId = `${props.id}-validation`
  const Icon = visible ? EyeOff : Eye
  return (
    <>
      <InputGroup>
        <InputGroupInput
          required
          maxLength={128}
          {...props}
          type={visible ? "text" : "password"}
          aria-invalid={props["aria-invalid"] ?? invalid}
          aria-describedby={invalid ? errorId : props["aria-describedby"]}
          onChange={(event) => {
            if (props["aria-invalid"] === undefined) setInvalid(!event.currentTarget.validity.valid)
            props.onChange?.(event)
          }}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            aria-label={t(visible ? "hidePassword" : "showPassword")}
            onClick={() => setVisible(!visible)}
          >
            <Icon aria-hidden="true" className="size-5" />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {invalid && (
        <FieldError id={errorId}>{t(props.minLength ? "passwordHint" : "required")}</FieldError>
      )}
    </>
  )
}

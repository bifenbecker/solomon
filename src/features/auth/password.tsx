"use client"

import { useState, type ComponentProps } from "react"
import { Eye, EyeOff } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/shared/ui/button"
import { Input } from "@/shared/ui/field"

export function PasswordInput(props: ComponentProps<"input">) {
  const t = useTranslations("auth")
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  return (
    <div className="relative">
      <Input
        required
        maxLength={128}
        {...props}
        type={visible ? "text" : "password"}
        className="pr-12"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute inset-y-0 right-0 text-muted-foreground"
        aria-label={t(visible ? "hidePassword" : "showPassword")}
        onClick={() => setVisible(!visible)}
      >
        <Icon aria-hidden="true" className="size-5" />
      </Button>
    </div>
  )
}

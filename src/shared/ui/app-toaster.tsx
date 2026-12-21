"use client"

import { Check, CircleAlert, Info, TriangleAlert, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Toaster } from "sonner"

export function AppToaster() {
  const t = useTranslations("common")
  return (
    <Toaster
      className="app-toasts"
      containerAriaLabel={t("notifications")}
      position="bottom-right"
      theme="light"
      closeButton
      expand
      gap={12}
      duration={5400}
      offset={24}
      mobileOffset={12}
      icons={{
        success: <Check aria-hidden />,
        info: <Info aria-hidden />,
        warning: <TriangleAlert aria-hidden />,
        error: <CircleAlert aria-hidden />,
        close: <X size={19} aria-hidden />,
      }}
      toastOptions={{
        unstyled: true,
        closeButtonAriaLabel: t("closeToast"),
        classNames: {
          toast: "app-toast",
          icon: "grid size-10 place-items-center rounded-full [&>svg]:size-5",
          content: "col-start-2 min-w-0 self-center",
          title: "text-base leading-snug font-semibold text-primary",
          description: "mt-1 text-sm leading-snug text-muted-foreground",
          closeButton:
            "absolute top-3 right-1 grid size-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-primary",
          actionButton:
            "col-start-2 -mb-2 min-h-11 justify-self-start text-left text-sm font-medium text-primary underline underline-offset-4",
        },
      }}
    />
  )
}

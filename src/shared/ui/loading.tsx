import { useTranslations } from "next-intl"
import { cn } from "../lib/utils"
import { Skeleton } from "./surfaces"

export function CabinetLoader() {
  const t = useTranslations("common")
  return (
    <output className="fixed inset-0 grid place-content-center justify-items-center gap-6 overflow-auto bg-primary p-6 text-center font-medium text-primary-foreground">
      <span className="relative grid size-28 place-items-center" aria-hidden="true">
        <img src="/solomon-seal.png" width="70" height="70" alt="" />
        <svg
          viewBox="0 0 112 112"
          fill="none"
          className="absolute inset-0 size-full motion-safe:animate-[spin_1.85s_linear_infinite]"
        >
          <circle cx="56" cy="56" r="53" stroke="#a7c4ce" strokeOpacity=".33" strokeWidth="1.5" />
          <circle
            cx="56"
            cy="56"
            r="53"
            stroke="#93d84f"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="98 236"
          />
        </svg>
      </span>
      {t("opening")}
    </output>
  )
}

type Variant = "cases" | "chat" | "documents" | "calendar" | "notifications"

export function ListSkeleton({ variant }: { variant: Variant }) {
  const t = useTranslations("common")
  const calendar = variant === "calendar"
  const chat = variant === "chat"
  return (
    <div className="min-w-0 rounded-xl bg-card px-4 py-2">
      <output className="sr-only">{t("loading")}</output>
      <Skeleton className="space-y-1 bg-transparent">
        {calendar && (
          <div className="grid grid-cols-7 justify-items-center gap-2 pb-2">
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i} className="h-7 w-2/3 max-w-10 rounded-lg bg-[#edf3f5]" />
            ))}
          </div>
        )}
        {["w-2/3", "w-1/2", "w-3/4"].map((width, index) => (
          <div
            key={width}
            className={cn(
              "flex min-h-16 items-center gap-3",
              chat ? index === 1 && "flex-row-reverse" : "not-first:border-t not-first:border-muted",
            )}
          >
            <span
              className={cn(
                "shrink-0 rounded-xl bg-[#e1ebef]",
                calendar ? "h-3 w-1/6 max-w-16" : "size-9",
                (chat || variant === "notifications") && "rounded-full",
              )}
            />
            {chat ? (
              <span
                className={cn(
                  "h-10 rounded-2xl bg-[#edf3f5]",
                  index === 1 ? "w-2/5 rounded-br-sm bg-[#e1ebef]" : "w-1/2 rounded-bl-sm",
                )}
              />
            ) : (
              <div className={cn("flex-1 space-y-2", calendar && "border-l-3 pl-3")}>
                <div className={cn("h-3 rounded-full bg-[#e1ebef]", width)} />
                <div className="h-2 w-2/5 rounded-full bg-[#edf3f5]" />
              </div>
            )}
            {variant === "cases" && <span className="h-5 w-1/6 max-w-18 rounded-full bg-[#edf3f5]" />}
          </div>
        ))}
      </Skeleton>
    </div>
  )
}

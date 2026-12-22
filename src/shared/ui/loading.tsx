import { useTranslations } from "next-intl"
import { cn } from "../lib/utils"
import { Skeleton } from "./surfaces"

export function CabinetLoader() {
  const t = useTranslations("common")
  return (
    <output className="fixed inset-0 grid place-items-center bg-[#edf6f9]/10 backdrop-blur-[3px]">
      <span className="relative size-[92px] text-primary" aria-hidden="true">
        <span className="absolute inset-0 bg-current [mask:url(/solomon-seal.png)_center/contain_no-repeat]" />
        <svg
          viewBox="0 0 100 100"
          fill="none"
          strokeLinecap="round"
          className="cabinet-orbits absolute -inset-[10%] size-[120%]"
        >
          <circle
            cx="50"
            cy="50"
            r="45"
            pathLength="100"
            stroke="#65a826"
            strokeWidth="2.4"
            strokeDasharray="20 30"
          />
          <circle
            cx="50"
            cy="50"
            r="48.5"
            pathLength="100"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="10 40"
          />
        </svg>
      </span>
      <span className="sr-only">{t("opening")}</span>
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

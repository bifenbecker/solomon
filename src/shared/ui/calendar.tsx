"use client"

import { useLocale } from "next-intl"
import { DayPicker, type DayPickerProps } from "react-day-picker"
import { ru, uk } from "react-day-picker/locale"
import { cn } from "../lib/utils"
import { buttonVariants } from "./button"

const navigationButton = buttonVariants({
  variant: "ghost",
  size: "icon",
  className: "absolute top-0 [&_svg]:fill-current",
})

export function Calendar({ className, classNames, locale, ...props }: DayPickerProps) {
  const appLocale = useLocale() === "ru" ? ru : uk
  const translated = locale?.code === "ru" ? ru : locale?.code === "uk" ? uk : appLocale
  return (
    <DayPicker
      showOutsideDays
      navLayout="around"
      locale={{ ...translated, ...locale }}
      className={cn("@container w-full min-w-0 text-sm tabular-nums", className)}
      classNames={{
        months: "relative flex flex-wrap gap-6",
        month: "relative min-w-0 flex-1 basis-64",
        month_caption:
          "flex min-h-11 items-center justify-center pt-11 text-center font-heading text-lg font-semibold wrap-anywhere text-primary @3xs:px-11 @3xs:pt-0",
        caption_label: "inline-flex items-center gap-1 capitalize",
        dropdowns: "flex flex-wrap justify-center gap-1",
        dropdown_root: "relative rounded-md px-1 focus-within:outline-2 focus-within:outline-ring",
        dropdown: "absolute inset-0 w-full opacity-0",
        chevron: "size-4 fill-current",
        button_previous: cn(navigationButton, "left-0"),
        button_next: cn(navigationButton, "right-0"),
        month_grid: "w-full table-fixed",
        weekday: "h-9 text-xs font-medium text-muted-foreground capitalize",
        week_number: "text-xs text-muted-foreground",
        day: "relative h-11 p-0 text-center",
        day_button:
          "mx-auto flex min-h-11 w-full max-w-11 items-center justify-center rounded-lg font-medium transition-colors hover:bg-secondary focus-visible:relative focus-visible:z-10 focus-visible:-outline-offset-2",
        outside: "text-muted-foreground",
        today:
          "font-bold [&>button]:font-bold [&>button]:ring-1 [&>button]:ring-primary [&>button]:ring-inset",
        selected: "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:outline-offset-1",
        range_middle: "bg-secondary [&>button]:bg-secondary [&>button]:text-secondary-foreground",
        disabled: "pointer-events-none opacity-45",
        hidden: "invisible",
        ...classNames,
      }}
      {...props}
    />
  )
}

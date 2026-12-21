import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export type StyledProps<Props> = Omit<Props, "className"> & { className?: string }

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

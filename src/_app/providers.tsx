"use client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import { ApiProblem } from "@/shared/api"
import { AppToaster } from "@/shared/ui/app-toaster"

export function Providers({ children, offline = false }: { children: ReactNode; offline?: boolean }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            enabled: !offline,
            staleTime: 60000,
            gcTime: 300000,
            retry: false,
            refetchOnWindowFocus: false,
          },
          mutations: {
            retry: false,
            onError: (error) => {
              if (error instanceof ApiProblem && error.detail) toast.error(error.detail)
            },
          },
        },
      }),
  )
  return (
    <QueryClientProvider client={client}>
      {children}
      <AppToaster />
    </QueryClientProvider>
  )
}

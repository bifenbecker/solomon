"use client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useState, type ReactNode } from "react"
import { toast, Toaster } from "sonner"
import { ApiProblem } from "@/shared/api"

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 60000, gcTime: 300000, retry: false, refetchOnWindowFocus: false },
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
      <Toaster
        position="top-center"
        closeButton
        theme="light"
        toastOptions={{ className: "!font-sans" }}
      />
    </QueryClientProvider>
  )
}

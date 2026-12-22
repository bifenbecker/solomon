import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { DevicesPage } from "@/_pages/devices"
import { Providers } from "@/_app/providers"
import { getUser } from "@/server/auth"
import { AccessGate } from "@/_app/access-gate"

export default async function Page() {
  const request = await headers()
  const user = await getUser(request)
  if (!user) redirect("/login")
  return (
    <Providers>
      <AccessGate userId={user.id}>
        <DevicesPage key={user.id} userId={user.id} lawyer={user.lawyer} />
      </AccessGate>
    </Providers>
  )
}

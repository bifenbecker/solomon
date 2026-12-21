import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { DevicesPage } from "@/_pages/devices"
import { Providers } from "@/_app/providers"
import { getUser } from "@/server/auth"
import { getDeviceState } from "@/server/devices"

export default async function Page() {
  const request = await headers()
  const user = await getUser(request)
  if (!user) redirect("/login")
  const initial = await getDeviceState(request, user.id)
  return (
    <Providers>
      <DevicesPage key={user.id} initial={initial} name={user.name} lawyer={user.lawyer} />
    </Providers>
  )
}

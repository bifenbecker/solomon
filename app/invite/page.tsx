import { InvitePage } from "@/_pages/cases"
import { Providers } from "@/_app/providers"
import { AccessGate } from "@/_app/access-gate"

export default function Page() {
  return (
    <Providers>
      <AccessGate>
        <InvitePage />
      </AccessGate>
    </Providers>
  )
}

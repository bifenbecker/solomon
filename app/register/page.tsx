import { AuthPage } from "@/_pages/auth"

export default async function Register({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string }>
}) {
  return <AuthPage invited={(await searchParams).invite === "1"} registering />
}

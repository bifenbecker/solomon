import { cache } from "react"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { currentActor } from "@/server/session"
import { HttpError } from "@/server/errors"

export const workspaceActor = cache(async () => {
  try {
    const actor = await currentActor(await headers())
    if (!actor) redirect("/login")
    return actor
  } catch (error) {
    if (error instanceof HttpError && error.code === "device_required") redirect("/devices")
    throw error
  }
})

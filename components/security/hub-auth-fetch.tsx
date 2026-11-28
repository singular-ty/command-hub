"use client"

import { useEffect } from "react"
import { installHubAuthFetch } from "@/lib/client/hub-auth-fetch"

/** Mounts once in the root layout; see lib/client/hub-auth-fetch.ts. Renders nothing. */
export function HubAuthFetch() {
  useEffect(() => {
    installHubAuthFetch()
  }, [])
  return null
}

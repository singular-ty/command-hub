"use client"

import { useSyncExternalStore } from "react"
import { getHubToken, setHubToken, subscribeHubToken } from "@/lib/phonesuite/adb-client"

/** Memory-only hub token shared across the Phone Suite views (never written to storage). */
export function useHubToken(): [string, (next: string) => void] {
  const token = useSyncExternalStore(subscribeHubToken, getHubToken, () => "")
  return [token, setHubToken]
}

"use client"

/** Task-constellation deploy / anti-drift / return-to-self panel (GB-78) with the hub token from this browser. */
import { useCallback } from "react"
import { ConstellationPanel } from "@/components/brain/ConstellationPanel"

export function ConstellationPanelClient() {
  const headers = useCallback((): Record<string, string> => {
    const t = typeof window !== "undefined" ? localStorage.getItem("hub-api-token") || "" : ""
    return t ? { authorization: `Bearer ${t}` } : {}
  }, [])
  return <ConstellationPanel headers={headers} />
}

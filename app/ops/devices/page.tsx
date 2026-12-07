import { permanentRedirect } from "next/navigation"

export const dynamic = "force-dynamic"

/** Phone tools live under /signal/phone (t1763u layout). Query-aware so old ?tab= values are not lost. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const tab = typeof sp.tab === "string" ? sp.tab : ""
  const map: Record<string, string> = { phone: "suite", graphene: "graphene" }
  permanentRedirect(`/signal/phone?tab=${map[tab] || "suite"}`)
}

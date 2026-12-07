export const dynamic = "force-dynamic"
export const runtime = "nodejs"

// @public-route Pod liveness beacon for other AURORA BLACK hub nodes on the tailnet: returns only {ok, handle, product}. No data, no versions, no secrets.
import { json } from "@/lib/aurora/http"
import { nodeHandle } from "@/lib/aurora/pods"

export async function GET() {
  return json({ ok: true, handle: nodeHandle(), product: "aurora-black" })
}

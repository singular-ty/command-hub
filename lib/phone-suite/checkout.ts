/**
 * Pay-vendor flow (S3v3n rule, t1318u): XMR direct when the vendor takes it → else swap XMR→BTC/LTC/USDC
 * at checkout for the exact invoice (non-custodial / non-KYC routes first) → pay → no standing exchange
 * balance. Card vendors are paid by card only on an operator-approved order card.
 * Reuses the hub Monero wallet (lib/monero-wallet, human-approved capped sends) for the XMR leg.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { VENDORS } from "@/lib/monero-wallet/vendors"

export type PayRoute = "xmr-direct" | "swap-then-pay" | "card-on-approval"

export interface CheckoutPlan {
  vendor: string
  route: PayRoute
  invoiceUsd: number
  swapTarget: "BTC" | "LTC" | "USDC" | null
  bufferUsd: number
  steps: string[]
  notes: string[]
}

const PHONE_VENDORS: Array<{ vendor: string; xmr: "yes" | "no" | "via-swap"; accepts: Array<"BTC" | "LTC" | "USDC" | "card"> }> = [
  { vendor: "Silent.link (eSIM)", xmr: "yes", accepts: ["BTC", "USDC"] },
  { vendor: "JMP.chat (phone number)", xmr: "yes", accepts: ["BTC", "card"] },
  { vendor: "Twilio", xmr: "no", accepts: ["card"] },
  { vendor: "ElevenLabs", xmr: "no", accepts: ["card"] },
  { vendor: "Telnyx", xmr: "no", accepts: ["card", "BTC"] },
  { vendor: "VoIP.ms", xmr: "no", accepts: ["card"] },
]

export function vendorList() {
  const fromWallet = VENDORS.map((v) => ({ vendor: v.vendor, xmr: v.xmr, accepts: /USDC/.test(v.crypto) ? (["USDC"] as const) : /BTC/.test(v.crypto) ? (["BTC"] as const) : ([] as const) }))
  return [...PHONE_VENDORS, ...fromWallet.filter((v) => !PHONE_VENDORS.some((p) => p.vendor === v.vendor))]
}

export function planCheckout(vendor: string, invoiceUsd: number): CheckoutPlan | { error: string } {
  if (!Number.isFinite(invoiceUsd) || invoiceUsd <= 0 || invoiceUsd > 10_000) return { error: "invoiceUsd must be > 0 and ≤ 10000" }
  const v = vendorList().find((x) => x.vendor.toLowerCase() === vendor.toLowerCase())
  if (!v) return { error: "unknown vendor — add it to lib/phone-suite/checkout.ts or lib/monero-wallet/vendors.ts with a source" }
  const notes = ["The vendor account can still identify you; a private payment hides only the payment.", "Lawful purchases only; keep your own records for taxes."]
  if (v.xmr === "yes")
    return { vendor: v.vendor, route: "xmr-direct", invoiceUsd, swapTarget: null, bufferUsd: 0, notes, steps: ["Open the vendor invoice and copy the XMR address + amount.", "Hub › Wallet › request payment (amount = invoice).", "Approve in the hub UI by re-typing amount + last 6 address chars (caps apply)."] }
  const coin = (["BTC", "LTC", "USDC"] as const).find((c) => (v.accepts as readonly string[]).includes(c))
  if (coin) {
    const buffer = +Math.max(0.5, invoiceUsd * 0.03).toFixed(2)
    return {
      vendor: v.vendor, route: "swap-then-pay", invoiceUsd, swapTarget: coin, bufferUsd: buffer, notes: [...notes, "Swap services named here are UNVERIFIED for current terms; Trocador's partners may apply KYC on large swaps."],
      steps: [
        `Open the vendor invoice (${coin}) — lock the exact amount and address.`,
        `Create a fixed-output swap XMR→${coin} for exactly the invoice to the VENDOR address (Haveno/RetoSwap or Bisq for BTC; Trocador fixed-rate for LTC/USDC) — never to an exchange account.`,
        `Hub › Wallet › request payment to the swap's XMR deposit address for the quoted XMR (≈ invoice + $${buffer} buffer), approve in UI.`,
        "Confirm the vendor marks the invoice paid; nothing is left on any exchange.",
      ],
    }
  }
  return { vendor: v.vendor, route: "card-on-approval", invoiceUsd, swapTarget: null, bufferUsd: 0, notes: [...notes, "This vendor takes no XMR/BTC/LTC/USDC at this tier."], steps: ["Pay by card only through an operator-approved order card for the exact amount (Mercury debit on file).", "No stored balance beyond the vendor's own minimum top-up."] }
}

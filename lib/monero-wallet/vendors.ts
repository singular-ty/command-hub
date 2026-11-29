/**
 * Who takes Monero / crypto — researched 2026-11-29 on official pages unless marked UNVERIFIED.
 * Shown in the wallet UI so the operator knows where XMR works directly vs needs a swap.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export interface VendorPay {
  vendor: string
  category: "gpu" | "ai" | "vpn" | "email" | "phone"
  xmr: "yes" | "no" | "via-swap"
  crypto: string
  kyc: string
  source: string
  checked: string
}

export const VENDORS: VendorPay[] = [
  { vendor: "Mullvad VPN", category: "vpn", xmr: "yes", crypto: "XMR, BTC, BCH (10% off); cash by mail", kyc: "none — account number only", source: "https://mullvad.net/en/pricing", checked: "2026-11-29" },
  { vendor: "Silent.link (eSIM)", category: "phone", xmr: "yes", crypto: "BTC, Lightning, XMR/USDT via Altcoins button", kyc: "none — no email", source: "https://silent.link/ (XMR per xmrlist.com, 2026-11-01)", checked: "2026-11-29" },
  { vendor: "JMP.chat (phone number)", category: "phone", xmr: "yes", crypto: "XMR, BTC, BCH, ETH top-ups", kyc: "none documented", source: "https://jmp.chat/faq ; https://blog.jmp.chat/b/january-newsletter-2023", checked: "2026-11-29" },
  { vendor: "Proton / Proton VPN", category: "vpn", xmr: "via-swap", crypto: "BTC on-chain only (no Lightning, no XMR); cash by mail", kyc: "none, payment credited to a Proton username", source: "https://proton.me/support/payment-options", checked: "2026-11-29" },
  { vendor: "Venice.ai", category: "ai", xmr: "via-swap", crypto: "BTC (BTCPay, yearly plans only); USDC for API credits / x402 on Base or Solana", kyc: "none documented", source: "https://venice.ai/faqs/all ; https://docs.venice.ai/guides/integrations/x402-venice-api", checked: "2026-11-29" },
  { vendor: "OpenRouter", category: "ai", xmr: "via-swap", crypto: "USDC via Coinbase checkout (5% fee, non-refundable)", kyc: "none at OpenRouter; Coinbase checkout may restrict accounts", source: "https://openrouter.ai/docs/faq", checked: "2026-11-29" },
  { vendor: "Runpod", category: "gpu", xmr: "via-swap", crypto: "crypto via Crypto.com processor (coins not named)", kyc: "KYC required before first crypto payment", source: "https://docs.runpod.io/accounts-billing/billing", checked: "2026-11-29" },
  { vendor: "Vast.ai", category: "gpu", xmr: "via-swap", crypto: "BitPay, Crypto.com (crypto credits non-refundable)", kyc: "none documented; card + email verified before adding credit (per GPUwithCrypto, UNVERIFIED)", source: "https://docs.vast.ai/guides/reference/billing", checked: "2026-11-29" },
  { vendor: "Akash Network", category: "gpu", xmr: "via-swap", crypto: "AKT/ACT self-custody (Console Air/CLI); managed Console = card credits", kyc: "none for self-custody", source: "https://akash.network/docs/getting-started/how-funding-works/", checked: "2026-11-29" },
  { vendor: "Salad", category: "gpu", xmr: "via-swap", crypto: "USDC/USDT/RENDER on Solana", kyc: "none documented", source: "https://docs.salad.com/general/explanation/billing", checked: "2026-11-29" },
  { vendor: "io.net", category: "gpu", xmr: "via-swap", crypto: "USDC (Solana/Ethereum/Polygon), IO token", kyc: "none documented", source: "https://io.net/p/faq-what-payment-methods-does-io-net-accept", checked: "2026-11-29" },
  { vendor: "Spheron", category: "gpu", xmr: "via-swap", crypto: "USDC on several chains ($50 min crypto)", kyc: "none documented (UNVERIFIED, third-party summary)", source: "https://gpuwithcrypto.com/rent-gpu-with-crypto/", checked: "2026-11-29" },
  { vendor: "Hyperbolic", category: "gpu", xmr: "no", crypto: "current docs show card deposits only (2025 stablecoin option not in current docs)", kyc: "optional phone check", source: "https://www.hyperbolic.ai/docs/general/billing-payments", checked: "2026-11-29" },
]

export const SWAP_NOTES = [
  "Swaps (XMR → BTC/USDC) for vendors that do not take XMR: Bisq 1 (XMR/BTC, no account), RetoSwap/Haveno (P2P, non-custodial), Trocador (aggregator; KYC depends on the partner it routes to). Source: nokyc.watch / ghostswap.io summaries, 2026 — UNVERIFIED, check each service's current terms.",
  "The vendor account still identifies you even if payment is private; exchanges where you first buy coins usually know your identity.",
  "Swaps for lawful purchases only; follow your local tax and reporting rules.",
]

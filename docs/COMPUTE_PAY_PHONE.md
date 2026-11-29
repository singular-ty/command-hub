# Compute · Pay · Phone

Built on the G18 for S3v3n, 2026-11-29 (t1304u/t1306u). UI: `/compute-pay-phone`. APIs: `/api/pods`, `/api/xmr`, `/api/phone-privacy` (all need the hub token).
Research date: 2026-11-29. Prices change hourly. Sources are linked, and anything not checked on an official page is marked UNVERIFIED.

## 1. Remote GPU pods: research summary

| Provider | H100 $/GPU-h | RTX 4090 / 5090 $/h | Crypto / KYC | API for a hub | Notes |
|---|---|---|---|---|---|
| **Vast.ai** (marketplace) | from $1.73, typical $1.79 (aliteq feed, 2026-11-29) | 4090 from $0.24; 5090 from $0.21, typical $0.67 | BitPay / Crypto.com, non-refundable; no ID step documented | REST v0: search/create/destroy; offers readable without a key | Cheapest; host quality varies, so the adapter filters to verified hosts with reliability ≥ 0.98 |
| **Runpod** Community Cloud | PCIe $1.99, SXM $2.69 ([pricing](https://www.runpod.io/pricing), 2026-11-26) | 5090 $0.69, 4090 $0.34 | crypto via Crypto.com **with KYC first**; card | REST v2 (`api.runpod.io/v2`), best docs; default $80/h account limit | Most reliable "community" option. Startup program: $1,000 credits for startups that raised < $1M |
| **Akash** (decentralized) | avg $2.78 (min ~$2.55) ([pricing](https://akash.network/pricing/gpus/), 2026-11-29) | 5090 $0.58, 4090 $0.34 (thin supply) | managed Console = card credits; self-custody AKT/ACT via Console Air (no account) | Console API: deployments, bids, leases, close | Truly decentralized providers. No egress fees. Pricing ceiling and `runtimeLimitHours` are enforced on-chain/by Console. $1 trial credit |
| Salad | — (consumer GPUs only) | 5090 $0.25–0.60, 4090 $0.16–0.44 by tier ([pricing](https://salad.com/pricing/)) | USDC/USDT/RENDER on Solana | container groups, not SSH pods | Good for batch/stateless jobs. No interactive pods, so no adapter |
| io.net | $3.10 (computeprices, 2026-11-29) | — | USDC, IO token, card | yes | Pricier than Vast/Runpod |
| Fluence | container $1.24, VM $2.29 ([page](https://fluence.ai/solutions/generative-ai)) | 4090 $0.53 | USDC | yes | Worth a later adapter |
| TensorDock | $2.25 (page dated 2024, UNVERIFIED now) | 4090 $0.35 | unknown (billing behind login) | REST v2 | — |
| Spheron | $3.38 on-demand / $2.20 spot | 5090 $1.87 | USDC ($50 min) | yes | — |
| Prime Intellect | $3.50 | — | standard methods only | yes | Training clusters |
| Hyperbolic | $3.19 | — | card deposits only in current docs | yes | — |
| Phala GPU TEE | $3.08 (24 h minimum) | — | — | yes | **Only option with real TEE confidentiality** (Intel TDX + NVIDIA CC) |
| Aethir | ~$1.25 (third-party) | — | ATH, KYC to withdraw | application only, no self-serve | Not usable for a hub yet |
| Golem, Render (Dispersed), Nosana | — | Nosana 4090 $0.40, 5090 $0.50 | native tokens | job APIs | Golem showed ~0 active providers. Render/Nosana are job queues, not SSH pods |

**Picks (2026-11-29)**
- **Best overall:** Runpod Community Cloud. Best API, steady supply, H100 PCIe $1.99. The catch is KYC if you pay with crypto.
- **Cheapest:** Vast.ai. H100 SXM from $1.73, 5090 from about $0.21–0.67, and no KYC documented.
- **Best privacy / decentralized:** Akash. No account at all with Console Air and AKT/ACT, and hard on-chain price ceilings. Phala is the pick only when you need a TEE.
- **Best for training:** Runpod (H100/H200, multi-GPU) for LoRA and 70B work. Vast H100 SXM is the budget option. Prime Intellect for multi-node clusters.

**Privacy truth:** on every marketplace (Vast, Runpod Community, Akash) the host operator can technically read your container's disk and memory. Only a TEE (Phala) changes that. Keep secrets and private datasets off rented pods unless you encrypt them.

## 2. Chain design

`local 5080 Ollama (R0, free)` → `pod over ssh -L (R1, existing-pod)` → `paid serverless (R2, gated)`

Pods come from Vast (cheapest) with Runpod as the fallback for reliability and Akash for decentralization. Each pod:
- exposes **only 22/tcp**. Ollama binds `127.0.0.1:11434` inside the pod, and the hub reaches it with
  `ssh -N -L 127.0.0.1:11435:127.0.0.1:11434 …`. Then set `RUNPOD_OLLAMA_URL=http://127.0.0.1:11435`, which the overflow ladder's tunnel rung uses.
- is created only when `local-data/spend-gate.allow` contains `i-approve-spend` and `budget_usd=N`, and has not expired.
- reserves `price × maxHours` in `local-data/pod-ledger.json`. A create is refused when the reservations plus the settled cost would go over `min(budget_usd, POD_SPEND_CAP_USD)`.
- is destroyed by the reaper (runs on every `GET /api/pods`) once it passes its `maxHours` deadline. Akash also gets `runtimeLimitHours` and an SDL price ceiling.
- One operator account per provider. No account rotation and no free-tier farming.

## 3. Monero wallet

The hub talks to **your own local `monero-wallet-rpc`** (loopback only, digest login). The seed and wallet file never enter the hub.
- Receive: a fresh subaddress per vendor or payment.
- Send: off by default (`XMR_SEND_CAP_PER_TX=0`). When enabled, each payment is a pending request that you approve in the UI by re-typing the amount and the last 6 characters of the address. Per-payment and daily caps apply, and requests expire after 15 minutes. Agents and routines must never call approve.

Start the wallet RPC on the PC (example; keep the wallet password in a chmod 600 file):
`monero-wallet-rpc --wallet-file ~/xmr/hub --password-file ~/xmr/.pw --rpc-bind-ip 127.0.0.1 --rpc-bind-port 18088 --rpc-login hub:<pass> --daemon-address <your node or a trusted remote node>:18089`

**Who takes XMR** (2026-11-29): Mullvad (yes, 10% off), Silent.link (yes), JMP.chat (yes). **No XMR, BTC only:** Proton (BTC on-chain or cash), Venice (BTC for yearly plans; USDC for the API and x402). **USDC only:** OpenRouter (5% fee). GPU clouds take USDC/BTC or tokens. None take XMR directly, and Runpod requires KYC for crypto. To pay a BTC/USDC-only vendor: Bisq 1 (XMR/BTC), RetoSwap/Haveno (P2P), or Trocador (aggregator; KYC depends on the partner). These swap details are from secondary sources and are UNVERIFIED. Lawful use only. The vendor account still identifies you.

## 4. Phone / SMS privacy

- **Silent.link:** anonymous roaming eSIM, no KYC, pay with BTC/LN/XMR. The US.PLUS number receives SMS (and activation calls) only. **It cannot send SMS, has no legacy voice, and has no SMS/voice API.** Its public API covers orders only (status, top-up, renew). The hub shows order status from `SILENTLINK_ORDER_TOKEN`. Use it for the phone's data and for receiving activation codes.
- **JMP.chat** is the hub AI's number. It sends and receives SMS/MMS over XMPP (no HTTP API), has a SIP account for outbound calls and forwards inbound calls to a SIP URI, and accepts XMR. The hub sends and receives SMS over XMPP (`@xmpp/client`). **Voice is PLANNED** because it needs a SIP user agent plus TTS/STT. SIP calls are not encrypted.
- MySudo and Hushed have no API and are manual apps only. SMS-activation resale services are deliberately not integrated (ToS abuse risk).
- **Guard (every automated SMS/call):** consent on record (written consent for marketing), no opt-out (STOP and similar replies revoke instantly), 08:00–21:00 in the recipient's local time (timezone required), a daily cap, and a disclosure plus "Reply STOP to opt out" added to every message. Basis: TCPA and FCC 24-17 (Feb 2024, AI voices count as artificial voice), and 47 CFR 64.1200(c)(1). Not legal advice.
- **Limits:** the carrier and number provider see metadata. SMS and calls are not end-to-end encrypted. The phone's IMEI links SIMs. The other party keeps their own records. An XMR payment hides only the payment.

## 5. Env vars (server env or local `.env`, never git)

`RUNPOD_API_KEY`, `RUNPOD_CLOUD` (COMMUNITY|SECURE), `VAST_API_KEY`, `AKASH_API_KEY`, `POD_SSH_PUBLIC_KEY`, `POD_SPEND_CAP_USD`, `POD_LEDGER_FILE`, `SPEND_GATE_FILE`, `POD_IMAGE`, `POD_IMAGE_VAST`, `POD_IMAGE_AKASH`, `AKASH_DENOM`, `AKASH_BLOCKS_PER_HOUR`,
`MONERO_WALLET_RPC_URL`, `MONERO_WALLET_RPC_USER`, `MONERO_WALLET_RPC_PASSWORD`, `XMR_SEND_CAP_PER_TX`, `XMR_SEND_CAP_DAILY`, `XMR_PAYMENTS_FILE`,
`SILENTLINK_ORDER_TOKEN`, `JMP_XMPP_JID`, `JMP_XMPP_PASSWORD`, `JMP_XMPP_SERVICE`, `PHONE_SENDER_NAME`, `PHONE_MAX_OUTBOUND_PER_DAY`, `PHONE_CONSENT_FILE`, `PHONE_INBOX_FILE`.

## 6. Status

| Surface | Status |
|---|---|
| Spend gate + hard cap ledger + reaper | TESTED |
| Tunnel-only pod specs (Runpod/Vast/Akash) | TESTED (spec level) |
| Vast offers (live public read) / Akash price feed | TESTED live (opt-in `LIVE_NET=1`) |
| Runpod / Vast / Akash create → SSH → destroy | PARTIAL: code built against the official API docs, **not run live** (no keys yet) |
| Akash uact↔USD conversion | UNVERIFIED (assumes 1 ACT ≈ $1, 600 blocks/h) |
| Auto-spawned ssh tunnel | PARTIAL: the command is generated; you run it (or a routine does) |
| Monero RPC client (digest) + caps + approval | TESTED (loopback digest peer); live wallet not attached |
| Phone consent/TCPA guard | TESTED |
| JMP SMS over XMPP | PARTIAL: built, not_configured until JMP creds; not run live |
| Silent.link order status | PARTIAL: built, not_configured until the token is set |
| AI voice over SIP | PLANNED |

/**
 * Threat-intel source weights. Each provider result carries a `confidence` that the
 * aggregator uses as its weight in the reputation average. These numbers are fixed,
 * operator-set trust weights per source — not measured or calibrated probabilities —
 * so every result also carries `confidence_basis` saying so.
 *
 * Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC
 */
export const SOURCE_WEIGHTS = {
  virustotal: 0.9,
  abuseipdb: 0.9,
  censys: 0.85,
  otx: 0.85,
  greynoise: 0.85,
  greynoise_not_found: 0.6,
  threatcrowd: 0.7,
  threatcrowd_no_data: 0.5,
} as const

export const SOURCE_WEIGHT_BASIS = "operator-set source weight (fixed per provider), not a measured probability"
export const AGGREGATE_WEIGHT_BASIS = "mean of operator-set source weights for the sources that answered; not a measured probability"

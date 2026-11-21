/**
 * Map GET /api/live/beastwagon (lib/live/beastwagon.ts) to the BeastWagon
 * visualization's telemetry. No vehicle bus is attached to the hub, so battery,
 * solar, power and signal are null ("—") unless a real source exists. Temperature
 * is the host thermal zone (labelled), location only from a real GPSD TPV fix.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface WagonReadings {
  battery: number | null
  solar: number | null
  power: number | null
  temperature: number | null
  signalStrength: number | null
  location: { lat: number; lng: number; alt: number | null } | null
  source: string
}

export const NO_READINGS: WagonReadings = {
  battery: null,
  solar: null,
  power: null,
  temperature: null,
  signalStrength: null,
  location: null,
  source: "not connected — press START to read /api/live/beastwagon",
}

/** First TPV fix with lat/lon in a raw gpsd JSON stream. */
export function parseGpsdTpv(sample: unknown): { lat: number; lng: number; alt: number | null } | null {
  if (typeof sample !== "string") return null
  for (const line of sample.split("\n")) {
    try {
      const o = JSON.parse(line) as { class?: string; lat?: number; lon?: number; alt?: number; altMSL?: number }
      if (o.class === "TPV" && typeof o.lat === "number" && typeof o.lon === "number") {
        const alt = typeof o.altMSL === "number" ? o.altMSL : typeof o.alt === "number" ? o.alt : null
        return { lat: o.lat, lng: o.lon, alt }
      }
    } catch {
      /* not JSON */
    }
  }
  return null
}

export function readingsFromBeastWagon(body: unknown, httpStatus = 200): WagonReadings {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>
  if (httpStatus >= 400 || b.ok !== true) return { ...NO_READINGS, source: `beastwagon feed unavailable (HTTP ${httpStatus})` }
  const gpsd = (b.gpsd || {}) as { present?: boolean; sample?: unknown }
  const temp = typeof b.coolantC === "number" ? b.coolantC : null
  return {
    battery: null,
    solar: null,
    power: null,
    temperature: temp,
    signalStrength: null,
    location: gpsd.present ? parseGpsdTpv(gpsd.sample) : null,
    source: `${String(b.label || "host telemetry")}${b.vehicleAttached ? "" : " · no vehicle bus: battery/solar/power/signal not measured"}${
      temp === null ? "" : " · temperature = host thermal zone"
    }${gpsd.present ? "" : " · no GPSD fix"}`,
  }
}

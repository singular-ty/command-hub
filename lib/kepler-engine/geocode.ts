/**
 * Offline geocoding. Order of precedence:
 *   1. coordinates present in the data record            → method data-coordinates
 *   2. "City, ST" / "City, State" / "City, Country" match → gazetteer-qualified
 *   3. bare city name with exactly one gazetteer entry    → gazetteer-unique
 *   4. bare name with several entries                     → highest population, flagged ambiguous (INFERRED)
 * Countries / US states are recognized but never given a point. Nothing else is invented.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import type { GeoRef } from "./types"

export interface Place {
  geonameId: string
  name: string
  country: string
  admin1: string
  lat: number
  lon: number
  population: number
  featureCode: string
}

export interface Gazetteer {
  byName: Map<string, Place[]>
  countries: Map<string, { iso: string; name: string }>
  usStates: Map<string, string> // lower name or code -> code
  source: string
}

let cached: Gazetteer | null = null

export function gazetteerDir(env: Record<string, string | undefined> = process.env): string {
  return env.KEPLER_GAZETTEER_DIR?.trim() || path.join(process.cwd(), "lib", "kepler-engine", "gazetteer")
}

export function key(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
}

function readTsv(file: string): string[][] {
  return readFileSync(file, "utf8").split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split("\t"))
}

export function loadGazetteer(dir = gazetteerDir()): Gazetteer {
  if (cached && cached.source === dir) return cached
  const byName = new Map<string, Place[]>()
  for (const [geonameId, name, country, admin1, lat, lon, population, featureCode] of readTsv(path.join(dir, "geonames_places.tsv"))) {
    const p: Place = { geonameId, name, country, admin1, lat: Number(lat), lon: Number(lon), population: Number(population), featureCode }
    const k = key(name)
    const list = byName.get(k)
    if (list) list.push(p)
    else byName.set(k, [p])
  }
  const countries = new Map<string, { iso: string; name: string }>()
  for (const [iso, name] of readTsv(path.join(dir, "geonames_countries.tsv"))) countries.set(key(name), { iso, name })
  countries.set("usa", { iso: "US", name: "United States" })
  countries.set("us", { iso: "US", name: "United States" })
  countries.set("united states of america", { iso: "US", name: "United States" })
  countries.set("uk", { iso: "GB", name: "United Kingdom" })
  const usStates = new Map<string, string>()
  for (const [code, name] of readTsv(path.join(dir, "geonames_admin1_us.tsv"))) {
    usStates.set(key(name), code)
    usStates.set(code.toLowerCase(), code)
  }
  cached = { byName, countries, usStates, source: dir }
  return cached
}

export function isCountry(name: string, g = loadGazetteer()): boolean {
  return g.countries.has(key(name))
}

export function isUsState(name: string, g = loadGazetteer()): boolean {
  const k = key(name)
  return g.usStates.has(k) && k.length > 2
}

/** Resolve a location string. Returns null when no point can be honestly assigned. */
export function geocodeName(raw: string, g = loadGazetteer()): (GeoRef & { matched: string }) | null {
  const s = raw.trim()
  const parts = s.split(",").map((p) => p.trim()).filter(Boolean)
  if (parts.length >= 2) {
    const city = key(parts[0])
    const qual = key(parts[parts.length - 1])
    const list = g.byName.get(city) ?? []
    const st = g.usStates.get(qual)
    const ctry = g.countries.get(qual)
    const hits = st ? list.filter((p) => p.country === "US" && p.admin1 === st) : ctry ? list.filter((p) => p.country === ctry.iso) : []
    if (hits.length) {
      const best = [...hits].sort((a, b) => b.population - a.population)[0]
      return { lat: best.lat, lon: best.lon, method: "gazetteer-qualified", geonameId: best.geonameId, candidates: hits.length, evidenceClass: "DOCUMENTED", matched: `${best.name}, ${best.admin1 || best.country}` }
    }
  }
  const k = key(parts[0] ?? s)
  if (g.countries.has(k) || (g.usStates.has(k) && k.length > 2)) return null
  const list = g.byName.get(k)
  if (!list?.length) return null
  if (list.length === 1) {
    const p = list[0]
    return { lat: p.lat, lon: p.lon, method: "gazetteer-unique", geonameId: p.geonameId, candidates: 1, evidenceClass: "DOCUMENTED", matched: `${p.name}, ${p.admin1 || p.country}` }
  }
  const best = [...list].sort((a, b) => b.population - a.population)[0]
  return { lat: best.lat, lon: best.lon, method: "gazetteer-ambiguous-max-population", geonameId: best.geonameId, candidates: list.length, evidenceClass: "INFERRED", matched: `${best.name}, ${best.admin1 || best.country}` }
}

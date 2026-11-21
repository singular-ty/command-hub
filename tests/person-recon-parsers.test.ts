/**
 * Person & Place Recon — parsers, EXIF extraction, correlation labels, needs-key states, graph batches.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { extractMedia, parseTiff } from "@/lib/person-recon/exif"
import { correlate, correlateUsername, SITES, type SiteHit } from "@/lib/person-recon/username"
import { parseSocialscan, runSocialscan, runExiftool } from "@/lib/person-recon/engines"
import { parseCommons, parseFlickr, parseWigle, placeRecon } from "@/lib/person-recon/geo"
import { mediaBatch, usernameBatch, placeBatch } from "@/lib/person-recon/graph"
import { jpegWithExif, pngWithExif, sampleTiff, buildTiff, ascii } from "./fixtures/person-recon-exif"

const ENV = ["FLICKR_API_KEY", "WIGLE_API_NAME", "WIGLE_API_TOKEN", "SOCIALSCAN_BIN", "EXIFTOOL_BIN", "PATH", "NOMINATIM_URL"]
const saved: Record<string, string | undefined> = {}
beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k]
  for (const k of ["FLICKR_API_KEY", "WIGLE_API_NAME", "WIGLE_API_TOKEN", "SOCIALSCAN_BIN", "EXIFTOOL_BIN", "NOMINATIM_URL"]) delete process.env[k]
})
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
})

/** Records URLs and answers from a route table — a test double for the HTTP layer only. */
function fakeFetch(routes: Array<[RegExp, number, unknown]>) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = []
  const f = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url)
    calls.push({ url: u, headers: (init?.headers || {}) as Record<string, string> })
    const r = routes.find(([re]) => re.test(u))
    return new Response(r ? JSON.stringify(r[2]) : "{}", { status: r ? r[1] : 404 })
  }) as unknown as typeof fetch
  return { f, calls }
}

describe("EXIF / GPS extraction (native)", () => {
  it("extracts device, capture time, serials, people and GPS from a JPEG APP1 (little-endian)", () => {
    const xmp = '<x:xmpmeta><rdf:Description dc:creator="XMP Person" xmp:CreatorTool="FixtureXMP" photoshop:City="London"/></x:xmpmeta>'
    const m = extractMedia(jpegWithExif(sampleTiff(true), xmp))
    expect(m.format).toBe("jpeg")
    expect(m.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(m.device).toBe("TestCam Model X1")
    expect(m.gps).toMatchObject({ lat: 51.5007, lon: -0.1246, alt: 35, direction: 291.5, time: "2026-11-20T10:11:12Z" })
    expect(m.captured).toMatch(/^2026-11-20T10:11:12/)
    expect(m.serials).toContain("SN-0042")
    expect(m.people).toContain("Jane Operator")
    expect(m.software).toBe("FixtureWriter 1.0")
    expect(m.tags.Comment).toBe("fixture comment")
    expect(m.tags["XMP:City"]).toBe("London")
  })
  it("parses big-endian TIFF and PNG eXIf identically", () => {
    const be = extractMedia(sampleTiff(false))
    expect(be.format).toBe("tiff")
    expect(be.gps).toMatchObject({ lat: 51.5007, lon: -0.1246 })
    const png = extractMedia(pngWithExif(sampleTiff(true)))
    expect(png.format).toBe("png")
    expect(png.gps).toMatchObject({ lat: 51.5007, lon: -0.1246 })
    expect(png.tags["PNG:Author"]).toBe("PNG Person")
  })
  it("no GPS → no position; unknown formats warn instead of guessing; corrupt TIFF is survivable", () => {
    const m = extractMedia(jpegWithExif(buildTiff([[ascii(0x010f, "OnlyMake")]])))
    expect(m.gps).toBeUndefined()
    expect(m.device).toBe("OnlyMake")
    const u = extractMedia(Buffer.from("not an image at all"))
    expect(u.format).toBe("unknown")
    expect(u.warnings.join(" ")).toMatch(/unsupported format/)
    const w: string[] = []
    expect(parseTiff(Buffer.from("XXXXXXXXXXXX"), w).tags).toEqual({})
    expect(w[0]).toMatch(/byte order/)
    const truncated = sampleTiff(true).subarray(0, 40)
    expect(() => extractMedia(truncated)).not.toThrow()
  })
})

describe("username correlation — honest evidence labels", () => {
  const hit = (site: string, linked: SiteHit["linked"], exists: boolean | null = true): SiteHit => ({ site, url: `https://${site}.example/u`, exists, status: 200, fields: {}, linked })
  it("Keybase proofs are proven, profile links are self-declared, same handle is explicitly not proof", () => {
    const c = correlate("alice", [
      hit("keybase", [
        { type: "username", value: "alice_gh", label: "PROVEN github account (Keybase signed proof)" },
        { type: "domain", value: "alice.dev", label: "PROVEN (Keybase dns proof)" },
      ]),
      hit("github", [{ type: "username", value: "alice_tw", label: "X/Twitter handle (GitHub profile)" }, { type: "domain", value: "alice.dev", label: "website (GitHub profile)" }]),
      hit("codeberg", [{ type: "domain", value: "alice.dev", label: "website (Codeberg profile)" }]),
      hit("gitlab", [], false),
    ])
    expect(c.filter((x) => x.kind === "proven").map((x) => x.to)).toEqual(["github:alice_gh", "domain:alice.dev"])
    expect(c.find((x) => x.kind === "self-declared" && x.to === "username:alice_tw")).toBeTruthy()
    expect(c.find((x) => x.kind === "self-declared" && x.to === "domain:alice.dev")?.from).toBe("github+codeberg")
    const same = c.find((x) => x.kind === "same-handle")
    expect(same?.detail).toMatch(/does NOT prove the same person/)
    expect(same?.from).not.toContain("gitlab")
  })
  it("queries only public profile APIs, classifies found / not found / unknown, rejects bad handles", async () => {
    const { f, calls } = fakeFetch([
      [/api\.github\.com\/users\/octo/, 200, { login: "octo", name: "The Octo", blog: "https://octo.example", twitter_username: "octo_tw", location: "SF" }],
      [/gitlab\.com\/api\/v4\/users/, 200, []],
      [/keybase\.io/, 200, { status: { code: 0 }, them: [null] }],
      [/hacker-news/, 200, null],
      [/lichess/, 503, {}],
    ])
    const r = await correlateUsername("octo", { fetchImpl: f }, ["github", "gitlab", "keybase", "hackernews", "lichess"])
    if (!r.ok) throw new Error(r.error)
    const by = Object.fromEntries(r.hits.map((h) => [h.site, h.exists]))
    expect(by).toEqual({ github: true, gitlab: false, keybase: false, hackernews: false, lichess: null })
    const gh = r.hits.find((h) => h.site === "github")!
    expect(gh.linked).toEqual(expect.arrayContaining([expect.objectContaining({ type: "username", value: "octo_tw" }), expect.objectContaining({ type: "domain", value: "octo.example" })]))
    for (const c of calls) expect(c.headers["user-agent"]).toMatch(/person-recon/)
    expect(calls.every((c) => /^https:\/\//.test(c.url))).toBe(true)
    expect((await correlateUsername("bad handle;rm", { fetchImpl: f })).ok).toBe(false)
    expect(SITES.map((s) => s.id)).not.toContain("reddit")
  })
})

describe("engines", () => {
  it("parses socialscan --json output (taken = exists, unknown when the check failed)", () => {
    const rows = parseSocialscan(
      {
        octocat: [
          { platform: "GitHub", available: "False", valid: "True", success: "True", message: "Username taken", link: "https://github.com/octocat" },
          { platform: "Reddit", available: "True", valid: "True", success: "True", message: "" },
          { platform: "Instagram", available: "False", valid: "False", success: "False", message: "rate limited" },
        ],
      },
      "octocat",
    )
    expect(rows.map((r) => [r.platform, r.exists])).toEqual([["GitHub", true], ["Reddit", false], ["Instagram", null]])
    expect(parseSocialscan({}, "x")).toEqual([])
  })
  it("reports not_installed honestly when socialscan / exiftool are absent", async () => {
    process.env.PATH = "/nonexistent-bin"
    expect(await runSocialscan("octocat")).toMatchObject({ ok: false, error: "not_installed" })
    expect(await runExiftool(Buffer.from("x"), "jpg")).toMatchObject({ ok: false, error: "not_installed" })
  })
})

describe("place recon sources", () => {
  it("parses Commons geosearch, Flickr and WiGLE payloads", () => {
    const c = parseCommons({ query: { pages: { "2": { pageid: 2, title: "File:B.jpg", imageinfo: [{ user: "Bob", timestamp: "2020-01-01T00:00:00Z", descriptionurl: "https://commons.wikimedia.org/wiki/File:B.jpg" }], coordinates: [{ lat: 1, lon: 2, dist: 80 }] }, "1": { pageid: 1, title: "File:A.jpg", imageinfo: [{}], coordinates: [{ lat: 1, lon: 2, dist: 10 }] } } } })
    expect(c.map((p) => [p.title, p.distM])).toEqual([["A.jpg", 10], ["B.jpg", 80]])
    expect(c[1].author).toBe("Bob")
    const fl = parseFlickr({ photos: { photo: [{ id: "9", owner: "o@N0", ownername: "Own", title: "", datetaken: "2021-05-05 10:00:00", latitude: "1.5", longitude: "2.5" }] } })
    expect(fl[0]).toMatchObject({ id: "flickr:9", url: "https://www.flickr.com/photos/o@N0/9", author: "Own", lat: 1.5, lon: 2.5 })
    const wg = parseWigle({ success: true, results: [{ ssid: "CafeNet", netid: "AA:BB:CC:00:11:22", trilat: 1, trilong: 2, encryption: "wpa2", lastupdt: "2024-02-02T00:00:00.000Z" }, { ssid: "x" }] })
    expect(wg).toEqual([{ ssid: "CafeNet", bssid: "aa:bb:cc:00:11:22", lat: 1, lon: 2, lastSeen: "2024-02-02T00:00:00.000Z", encryption: "wpa2" }])
  })
  it("Flickr and WiGLE show needs_key without any request; free sources run", async () => {
    const { f, calls } = fakeFetch([
      [/nominatim.*reverse/, 200, { display_name: "Westminster, London" }],
      [/commons\.wikimedia\.org/, 200, { query: { pages: {} } }],
    ])
    const r = await placeRecon(51.5007, -0.1246, 300, { fetchImpl: f, noThrottle: true })
    const st = Object.fromEntries(r.sources.map((s) => [s.source, s.status]))
    expect(st).toEqual({ "OpenStreetMap Nominatim": "ok", "Wikimedia Commons": "ok", Flickr: "needs_key", WiGLE: "needs_key" })
    expect(r.address).toBe("Westminster, London")
    expect(calls.some((c) => /flickr|wigle/.test(c.url))).toBe(false)
  })
  it("uses keys when configured, sends WiGLE Basic auth, clamps radius, and surfaces a rejected key", async () => {
    process.env.FLICKR_API_KEY = "fk"
    process.env.WIGLE_API_NAME = "AIDname"
    process.env.WIGLE_API_TOKEN = "tok"
    const { f, calls } = fakeFetch([
      [/commons/, 200, { query: { pages: {} } }],
      [/api\.flickr\.com/, 200, { stat: "ok", photos: { photo: [{ id: "1", owner: "o" }] } }],
      [/api\.wigle\.net/, 401, { success: false }],
    ])
    const r = await placeRecon(10, 20, 999_999, { fetchImpl: f, noThrottle: true }, { reverse: false })
    expect(r.radiusM).toBe(10_000)
    expect(r.sources.find((s) => s.source === "Flickr")).toMatchObject({ status: "ok", count: 1 })
    expect(r.sources.find((s) => s.source === "WiGLE")).toMatchObject({ status: "error", detail: "key rejected (401)" })
    const wig = calls.find((c) => /wigle/.test(c.url))!
    expect(wig.headers.authorization).toBe(`Basic ${Buffer.from("AIDname:tok").toString("base64")}`)
    expect(calls.some((c) => /nominatim/.test(c.url))).toBe(false)
  })
})

describe("intel-graph batches", () => {
  it("builds typed, cross-linkable nodes and never embeds the media bytes", () => {
    const m = extractMedia(jpegWithExif(sampleTiff()))
    const mb = mediaBatch(m, "photo.jpg", "Westminster")
    expect(mb.nodes.every((n) => n.source === "osint")).toBe(true)
    expect(JSON.stringify(mb)).toContain(m.sha256)
    expect(JSON.stringify(mb)).not.toContain("Exif\\u0000")
    const ub = usernameBatch("alice", [{ site: "github", url: "https://github.com/alice", exists: true, status: 200, fields: {}, linked: [{ type: "domain", value: "alice.dev", label: "website (GitHub profile)" }] }], [])
    expect(ub.nodes.map((n) => n.type)).toEqual(expect.arrayContaining(["username", "url", "domain"]))
    const pb = placeBatch({ lat: 1, lon: 2, radiusM: 100, photos: [], wifi: [{ ssid: "n", bssid: "aa:bb:cc:dd:ee:ff", lat: 1, lon: 2 }], sources: [] })
    expect(pb.nodes.length).toBeGreaterThan(0)
  })
})

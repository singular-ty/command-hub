/**
 * iKy module catalog for the Command Hub integration.
 *
 * iKy (https://github.com/kennbroorg/iKy) is a GPL-3.0 OSINT tool by Kennedy Bro (kennbroorg)
 * and contributors. The hub does NOT vendor any iKy source: iKy runs as its own local service
 * and the hub talks to its HTTP API through an authenticated server-side proxy.
 *
 * `requires` mirrors iKy's backend/factories/apikeys_default.json key names (key VALUES are never
 * read into the hub). `probe` records what a real call returned on the box against upstream
 * commit IKY_UPSTREAM_COMMIT with a dummy selector — it is history, not a live status. The live
 * page always shows the real result of the run the operator starts.
 *
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type IkySelector = "username" | "email" | "username|email"

export interface IkyModuleInfo {
  id: string
  label: string
  category: "social" | "identity" | "dating-payments" | "music" | "reputation" | "leaks" | "search"
  selector: IkySelector
  /** iKy apikey field names the module needs (empty = keyless). */
  requires: string[]
  /** session cookies (imported into iKy, never into the hub) */
  cookies?: boolean
  tor?: boolean
  /** measured 2026-11-21 against IKY_UPSTREAM_COMMIT */
  probe: string
}

export const IKY_UPSTREAM_REPO = "https://github.com/kennbroorg/iKy"
export const IKY_UPSTREAM_COMMIT = "f223ad5114eb05c821531ba34042e23d941db735"
export const IKY_LICENSE = "GPL-3.0"

export const IKY_MODULES: IkyModuleInfo[] = [
  { id: "github", label: "GitHub", category: "identity", selector: "username", requires: [], probe: "returned profile, graph, timeline, contribution calendar" },
  { id: "gitlab", label: "GitLab", category: "identity", selector: "username", requires: [], probe: "upstream bug: task rejects dev_mode kwarg (TypeError)" },
  { id: "keybase", label: "Keybase", category: "identity", selector: "username", requires: [], probe: "real call; dummy user not found" },
  { id: "sherlock", label: "Sherlock", category: "identity", selector: "username", requires: [], probe: "upstream bug: task rejects dev_mode kwarg (TypeError)" },
  { id: "socialscan", label: "socialscan", category: "identity", selector: "username|email", requires: [], probe: "returned graph" },
  { id: "holehe", label: "holehe", category: "identity", selector: "email", requires: [], probe: "returned graph (site registration checks)" },
  { id: "usersearch", label: "UserSearch", category: "identity", selector: "username", requires: [], probe: "upstream bug: task rejects dev_mode kwarg (TypeError)" },
  { id: "skype", label: "Skype", category: "identity", selector: "username", requires: [], probe: "upstream: task not registered in celery worker" },
  { id: "mastodon", label: "Mastodon", category: "social", selector: "username", requires: [], probe: "real call; dummy user not found" },
  { id: "reddit", label: "Reddit", category: "social", selector: "username", requires: [], probe: "real call; Reddit answered 403 for dummy user" },
  { id: "twitch", label: "Twitch", category: "social", selector: "username", requires: ["twitch_client_id", "twitch_client_secret"], probe: "returned graph" },
  { id: "tiktok", label: "TikTok", category: "social", selector: "username", requires: ["tiktok_cookies"], cookies: true, probe: "returned graph" },
  { id: "youtube", label: "YouTube", category: "social", selector: "username", requires: ["youtube_key"], probe: "needs youtube_key" },
  { id: "twitter", label: "Twitter / X", category: "social", selector: "username", requires: ["twitter_cookies"], cookies: true, probe: "needs twitter_cookies" },
  { id: "linkedin", label: "LinkedIn", category: "social", selector: "username", requires: ["linkedin_cookies"], cookies: true, probe: "needs linkedin_cookies" },
  { id: "instagram", label: "Instagram", category: "social", selector: "username", requires: ["instagram_user", "instagram_pass"], probe: "upstream bug: task rejects dev_mode kwarg (TypeError)" },
  { id: "venmo", label: "Venmo", category: "dating-payments", selector: "username", requires: [], probe: "real call; dummy user not found" },
  { id: "tinder", label: "Tinder", category: "dating-payments", selector: "username", requires: [], probe: "upstream: task not registered in celery worker" },
  { id: "spotify", label: "Spotify", category: "music", selector: "username", requires: ["spotify_client_id", "spotify_client_secret"], probe: "needs Spotify credentials" },
  { id: "emailrep", label: "EmailRep", category: "reputation", selector: "email", requires: ["emailrep_key"], probe: "needs emailrep_key" },
  { id: "peopledatalabs", label: "People Data Labs", category: "reputation", selector: "email", requires: ["peopledatalabs_key"], probe: "needs peopledatalabs_key" },
  { id: "fullcontact", label: "FullContact", category: "reputation", selector: "email", requires: ["fullcontact_api"], probe: "discontinued upstream; task not registered" },
  { id: "leaks", label: "Leaks", category: "leaks", selector: "email", requires: [], probe: "real call; no leak found for dummy email" },
  { id: "leaklookup", label: "Leak-Lookup", category: "leaks", selector: "email", requires: ["leaklookup_key"], probe: "needs leaklookup_key" },
  { id: "hudsonrock", label: "Hudson Rock", category: "leaks", selector: "username|email", requires: [], probe: "returned graph" },
  { id: "darkweb", label: "Dark web", category: "leaks", selector: "username|email", requires: [], tor: true, probe: "needs a tor SOCKS proxy for full results" },
  { id: "search", label: "Web search", category: "search", selector: "username|email", requires: [], probe: "returned graph (DuckDuckGo)" },
]

export const IKY_MODULE_IDS: ReadonlySet<string> = new Set(IKY_MODULES.map((m) => m.id))

export function ikyModuleInfo(id: string): IkyModuleInfo | undefined {
  return IKY_MODULES.find((m) => m.id === id)
}

export const IKY_START_STEPS: string[] = [
  "Docker (default with the hub): scripts/hub-up.sh   — clones https://github.com/kennbroorg/iKy at the pinned commit out of tree, then docker compose -f docker-compose.yml -f docker-compose.iky.yml up -d --build",
  "Native hub: scripts/iky/install-iky.sh --native, then scripts/hub-start.sh (starts iKy unless --no-iky), or scripts/iky/iky-native.sh start",
  "Check: scripts/iky/install-iky.sh --check  ·  docker compose -f docker-compose.yml -f docker-compose.iky.yml ps  ·  scripts/iky/iky-native.sh status",
  "Ports (loopback only): iKy API 127.0.0.1:5000, iKy Redis 127.0.0.1:56379",
  "Point the hub at it with IKY_API_URL (compose sets http://iky-backend:5000; native default http://127.0.0.1:5000). Only loopback, private-LAN or the operator's container network are accepted.",
]

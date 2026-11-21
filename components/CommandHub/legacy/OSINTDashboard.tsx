"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Search, User, Mail, Globe, Phone, MapPin, Shield, AlertTriangle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { speak } from "@/lib/audio"

interface Profile {
  id: string
  name: string
  email: string
  phone: string
  location: string
  socialProfiles: {
    platform: string
    username: string
    url: string
  }[]
  leaks: {
    source: string
    date: string
    dataType: string
    severity: "high" | "medium" | "low"
  }[]
  aliases: string[]
}

export default function OSINTDashboard() {
  const [searchQuery, setSearchQuery] = useState("")
  const [isSearching, setIsSearching] = useState(false)
  const [selectedProfile, setSelectedProfile] = useState<Profile | null>(null)
  const [activeTab, setActiveTab] = useState<"profile" | "leaks" | "aliases">("profile")

  // No person-OSINT provider is connected, so there are no profiles. (The old list was invented
  // people, emails, phone numbers and breaches.) Domain / email-domain / IP queries run the real
  // live recon backend instead.
  const profiles: Profile[] = []
  const [notice, setNotice] = useState<string | null>(null)
  const [recon, setRecon] = useState<null | {
    domain: string
    dns: number
    subdomains: number
    technologies: string[]
    ports: number[]
  }>(null)

  const handleSearch = async () => {
    const q = searchQuery.trim()
    if (!q) return
    setIsSearching(true)
    setNotice(null)
    setRecon(null)
    speak(`Searching for ${q}`)
    try {
      const profile = profiles.find((p) => p.name.toLowerCase().includes(q.toLowerCase()))
      if (profile) {
        setSelectedProfile(profile)
        return
      }
      const target = q.includes("@") ? q.split("@")[1] : q
      const looksLikeHost = /^(\d{1,3}(\.\d{1,3}){3}|[a-z0-9-]+(\.[a-z0-9-]+)+)$/i.test(target)
      if (!looksLikeHost) {
        setNotice(
          "Person lookup is not connected: it needs a people-search or breach provider (e.g. a Have I Been Pwned API key). No profiles are invented. Domains, email domains and IPs use live recon.",
        )
        speak("Person lookup is not connected")
        return
      }
      const res = await fetch(`/api/live/recon?q=${encodeURIComponent(target)}`, { cache: "no-store" })
      const d = await res.json()
      if (!res.ok || d.ok === false) throw new Error(d.error || d.detail || `HTTP ${res.status}`)
      setRecon({
        domain: d.domain || target,
        dns: (d.dnsRecords || []).length,
        subdomains: (d.subdomains || []).length,
        technologies: d.technologies || [],
        ports: (d.ports || []).map((p: { port?: number } | number) => (typeof p === "number" ? p : Number(p.port))).filter((n: number) => Number.isFinite(n)),
      })
      speak(`Recon complete for ${target}`)
    } catch (e) {
      setNotice(`Lookup failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setIsSearching(false)
    }
  }

  return (
    <Card className="bg-dark-50 border-dark-300 shadow-lg h-full">
      <CardHeader className="border-b border-dark-300 bg-dark-100 flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Search className="h-5 w-5 text-blue-500" />
          OSINT Intelligence Dashboard
        </CardTitle>
        <Badge variant="outline" className="bg-blue-900/20 text-blue-400 border-blue-500">
          <Shield className="h-3 w-3 mr-1" /> Intelligence
        </Badge>
      </CardHeader>
      <CardContent className="p-4">
        <div className="flex gap-2 mb-4">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, email, or alias..."
            className="flex-grow bg-dark-200 border border-dark-300 rounded p-2 text-sm"
          />
          <button
            onClick={handleSearch}
            disabled={isSearching}
            className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded disabled:opacity-50"
          >
            {isSearching ? "Searching..." : "Search"}
          </button>
        </div>

        {selectedProfile ? (
          <div>
            <div className="flex mb-4">
              <button
                onClick={() => setActiveTab("profile")}
                className={`px-3 py-1 ${
                  activeTab === "profile"
                    ? "border-b-2 border-blue-500 text-blue-400"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Profile
              </button>
              <button
                onClick={() => setActiveTab("leaks")}
                className={`px-3 py-1 ${
                  activeTab === "leaks" ? "border-b-2 border-blue-500 text-blue-400" : "text-gray-400 hover:text-white"
                }`}
              >
                Data Leaks
              </button>
              <button
                onClick={() => setActiveTab("aliases")}
                className={`px-3 py-1 ${
                  activeTab === "aliases"
                    ? "border-b-2 border-blue-500 text-blue-400"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Aliases
              </button>
            </div>

            {activeTab === "profile" && (
              <div>
                <div className="mb-4 p-4 bg-dark-200 rounded-md">
                  <h3 className="text-xl font-bold mb-2">{selectedProfile.name}</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <div className="flex items-center gap-2">
                      <Mail className="h-4 w-4 text-gray-400" />
                      <span>{selectedProfile.email}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Phone className="h-4 w-4 text-gray-400" />
                      <span>{selectedProfile.phone}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-gray-400" />
                      <span>{selectedProfile.location}</span>
                    </div>
                  </div>
                </div>

                <h4 className="font-medium mb-2">Social Profiles</h4>
                <div className="grid grid-cols-1 gap-2 mb-4">
                  {selectedProfile.socialProfiles.map((profile, index) => (
                    <div key={index} className="flex items-center justify-between p-2 bg-dark-200 rounded-md">
                      <div className="flex items-center gap-2">
                        <Globe className="h-4 w-4 text-gray-400" />
                        <span>
                          {profile.platform}: {profile.username}
                        </span>
                      </div>
                      <a
                        href={profile.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-400 hover:text-blue-300 text-sm"
                      >
                        View
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === "leaks" && (
              <div>
                <h4 className="font-medium mb-2">Data Breach History</h4>
                {selectedProfile.leaks.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2">
                    {selectedProfile.leaks.map((leak, index) => (
                      <div key={index} className="p-3 bg-dark-200 rounded-md">
                        <div className="flex justify-between items-start mb-1">
                          <div className="font-medium">{leak.source}</div>
                          <Badge
                            className={`
                            ${leak.severity === "high" ? "bg-red-900/20 text-red-400 border-red-500" : ""}
                            ${leak.severity === "medium" ? "bg-yellow-900/20 text-yellow-400 border-yellow-500" : ""}
                            ${leak.severity === "low" ? "bg-green-900/20 text-green-400 border-green-500" : ""}
                          `}
                          >
                            {leak.severity === "high" && <AlertTriangle className="h-3 w-3 mr-1" />}
                            {leak.severity.charAt(0).toUpperCase() + leak.severity.slice(1)}
                          </Badge>
                        </div>
                        <div className="text-sm text-gray-400 mb-1">Date: {leak.date}</div>
                        <div className="text-sm">
                          <span className="text-gray-400">Compromised data:</span> {leak.dataType}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-gray-400 italic">No known data breaches</div>
                )}
              </div>
            )}

            {activeTab === "aliases" && (
              <div>
                <h4 className="font-medium mb-2">Known Aliases</h4>
                {selectedProfile.aliases.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {selectedProfile.aliases.map((alias, index) => (
                      <Badge key={index} className="bg-dark-300 text-gray-300">
                        <User className="h-3 w-3 mr-1" />
                        {alias}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <div className="text-gray-400 italic">No known aliases</div>
                )}
              </div>
            )}

            <button onClick={() => setSelectedProfile(null)} className="mt-4 text-sm text-blue-400 hover:text-blue-300">
              Back to search
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-64 text-gray-400">
            <Search className="h-12 w-12 mb-2 opacity-30" />
            {recon ? (
              <div className="text-sm text-gray-200 space-y-1 text-left">
                <p className="font-semibold">Live recon: {recon.domain}</p>
                <p>DNS records: {recon.dns}</p>
                <p>Subdomains seen in CT logs: {recon.subdomains}</p>
                <p>Technologies: {recon.technologies.length ? recon.technologies.join(", ") : "none detected"}</p>
                <p>Open ports (InternetDB): {recon.ports.length ? recon.ports.join(", ") : "none reported"}</p>
                <p className="text-xs text-gray-500">Source: /api/live/recon (DNS/RDAP/crt.sh/InternetDB)</p>
              </div>
            ) : notice ? (
              <p className="text-amber-400 text-sm max-w-md text-center">{notice}</p>
            ) : (
              <p>Search a domain, email or IP (live recon). Person lookup is not connected.</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

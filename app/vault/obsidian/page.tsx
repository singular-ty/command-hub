"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import NextLink from "next/link"
import { Sidebar } from "@/components/layout/sidebar"
import { TechPanel } from "@/components/ui/tech-panel"
import { TechButton } from "@/components/ui/tech-button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { AlertTriangle, BookOpen, Download, FileText, KeyRound, Link, Plus, RefreshCw, Save, Search } from "lucide-react"
import {
  extractTags,
  extractWikiLinks,
  filterNotes,
  formatNoteSize,
  noteTitle,
  vaultNotes,
  type VaultItem,
} from "@/lib/live/vault-view"

/**
 * Obsidian vault — real on-disk Markdown vault via /api/live/vault (OBSIDIAN_VAULT_PATH, or
 * local-data/obsidian-vault by default). Listing is a live directory walk; note bodies need
 * the hub token (content reads are gated). No sample notes are ever rendered.
 */

interface VaultListing {
  ok: boolean
  root?: string
  items?: VaultItem[]
  error?: string
}

interface OpenNote {
  rel: string
  content: string
  size: number
  modified: string
}

export default function ObsidianVaultPage() {
  const [listing, setListing] = useState<VaultListing | null>(null)
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [token, setToken] = useState("")
  const [searchQuery, setSearchQuery] = useState("")
  const [selected, setSelected] = useState<VaultItem | null>(null)
  const [note, setNote] = useState<OpenNote | null>(null)
  const [noteError, setNoteError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [newName, setNewName] = useState("")
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const authHeaders = useCallback(
    (json = false): Record<string, string> => {
      const h: Record<string, string> = {}
      if (json) h["Content-Type"] = "application/json"
      if (token.trim()) h.Authorization = `Bearer ${token.trim()}`
      return h
    },
    [token],
  )

  const load = useCallback(async () => {
    setLoading(true)
    setListError(null)
    try {
      const r = await fetch("/api/live/vault", { cache: "no-store" })
      const d = (await r.json().catch(() => null)) as VaultListing | null
      if (!r.ok || !d || d.ok === false) {
        setListing(null)
        setListError(d?.error || `Vault unavailable (HTTP ${r.status})`)
        return
      }
      setListing(d)
    } catch (e) {
      setListing(null)
      setListError(e instanceof Error ? e.message : "Vault unavailable")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const notes = useMemo(() => vaultNotes(listing?.items || []), [listing])
  const filtered = useMemo(() => filterNotes(notes, searchQuery), [notes, searchQuery])
  const totalBytes = useMemo(() => notes.reduce((n, i) => n + (i.size || 0), 0), [notes])

  const openNote = async (item: VaultItem) => {
    setSelected(item)
    setNote(null)
    setNoteError(null)
    setEditing(false)
    try {
      const qs = new URLSearchParams({ path: item.rel, read: "1" })
      const r = await fetch(`/api/live/vault?${qs}`, { cache: "no-store", headers: authHeaders() })
      const d = (await r.json().catch(() => null)) as (OpenNote & { ok?: boolean; error?: string }) | null
      if (!r.ok || !d || d.ok === false) {
        setNoteError(
          r.status === 401 || r.status === 403
            ? "Reading note content needs the hub token (HUB_API_TOKEN). Enter it above."
            : d?.error || `Could not read note (HTTP ${r.status})`,
        )
        return
      }
      setNote({ rel: d.rel, content: d.content, size: d.size, modified: d.modified })
      setDraft(d.content)
    } catch (e) {
      setNoteError(e instanceof Error ? e.message : "read failed")
    }
  }

  const save = async (rel: string, content: string) => {
    setBusy(true)
    setNotice(null)
    try {
      const r = await fetch("/api/live/vault", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ path: rel, content }) })
      const d = (await r.json().catch(() => null)) as { ok?: boolean; error?: string; detail?: string } | null
      if (!r.ok || !d || d.ok === false) {
        setNotice(r.status === 401 || r.status === 403 ? "Saving needs the hub token (HUB_API_TOKEN)." : d?.error || d?.detail || `Save failed (HTTP ${r.status})`)
        return false
      }
      setNotice(`Saved ${rel}`)
      await load()
      return true
    } finally {
      setBusy(false)
    }
  }

  const createNote = async () => {
    const base = newName.trim().replace(/[\\/]/g, "-")
    if (!base) return
    const rel = /\.(md|txt)$/i.test(base) ? base : `${base}.md`
    if (await save(rel, `# ${base.replace(/\.(md|txt)$/i, "")}\n`)) {
      setNewName("")
      await openNote({ name: rel, rel, type: "file", modified: new Date().toISOString() })
    }
  }

  const exportNote = () => {
    if (!note) return
    const url = URL.createObjectURL(new Blob([note.content], { type: "text/markdown" }))
    const a = document.createElement("a")
    a.href = url
    a.download = note.rel.split("/").pop() || "note.md"
    a.click()
    URL.revokeObjectURL(url)
  }

  const tags = note ? extractTags(note.content) : []
  const links = note ? extractWikiLinks(note.content) : []

  return (
    <div className="hub-shell flex bg-black">
      <Sidebar />
      <div className="flex-1 overflow-auto">
        <div className="p-6 space-y-4">
          <TechPanel title="OBSIDIAN VAULT INTEGRATION" subtitle="ON-DISK MARKDOWN VAULT · /api/live/vault" cornerAccent borderAccent>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <Badge
                  variant="outline"
                  className={`font-mono text-xs ${listing ? "border-green-400/50 text-green-400" : "border-red-400/50 text-red-400"}`}
                >
                  {loading ? "LOADING" : listing ? "CONNECTED" : "UNAVAILABLE"}
                </Badge>
                {listing && (
                  <>
                    <Badge variant="outline" className="border-dark-400/50 text-dark-600 font-mono text-xs">
                      {notes.length} notes · {formatNoteSize(totalBytes)}
                    </Badge>
                    <span className="font-mono text-xs text-dark-500 truncate max-w-[28rem]" title={listing.root}>
                      {listing.root}
                    </span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1" title="HUB_API_TOKEN — needed to read note bodies and save; memory only">
                  <KeyRound size={12} className="text-dark-500" />
                  <input
                    type="password"
                    autoComplete="off"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Hub token"
                    aria-label="Hub token"
                    className="h-8 w-36 bg-dark-200 border border-dark-300 rounded-sm px-2 text-xs font-mono text-dark-800"
                  />
                </label>
                <TechButton size="sm" variant="outline" onClick={() => void load()} disabled={loading} className="font-mono text-xs">
                  <RefreshCw size={12} className={`mr-1 ${loading ? "animate-spin" : ""}`} />
                  SYNC
                </TechButton>
              </div>
            </div>
          </TechPanel>

          {listError && (
            <TechPanel title="VAULT NOT CONFIGURED / UNAVAILABLE" cornerAccent borderAccent className="border-red-500/40">
              <div className="space-y-3 py-4">
                <div className="flex items-center gap-2 text-red-400 font-mono text-sm">
                  <AlertTriangle size={16} /> {listError}
                </div>
                <div className="font-mono text-xs text-dark-600 space-y-1">
                  <div>Setup:</div>
                  <div>1. Set <code>OBSIDIAN_VAULT_PATH=/absolute/path/to/your/vault</code> in the hub environment (or use the default <code>local-data/obsidian-vault</code>).</div>
                  <div>2. Make sure the hub process can read (and, for saving, write) that directory.</div>
                  <div>3. Restart the hub and press SYNC.</div>
                </div>
              </div>
            </TechPanel>
          )}

          {listing && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-1">
                <TechPanel title="VAULT BROWSER" cornerAccent borderAccent>
                  <div className="space-y-4">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-dark-500" />
                      <Input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter by path or name..."
                        className="pl-10 bg-dark-200 border-dark-300 text-dark-800 font-mono text-sm"
                      />
                    </div>
                    <div className="flex gap-2">
                      <Input
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && void createNote()}
                        placeholder="New note name"
                        className="bg-dark-200 border-dark-300 text-dark-800 font-mono text-xs"
                      />
                      <TechButton size="sm" variant="outline" disabled={busy || !newName.trim()} onClick={() => void createNote()} className="font-mono text-xs">
                        <Plus size={12} className="mr-1" />
                        NEW
                      </TechButton>
                    </div>
                    <ScrollArea className="h-96">
                      <div className="space-y-2">
                        {filtered.length === 0 && (
                          <div className="font-mono text-xs text-dark-500 text-center py-8">
                            {notes.length === 0 ? "The vault has no Markdown notes yet." : "No notes match the filter."}
                          </div>
                        )}
                        {filtered.map((item) => (
                          <div
                            key={item.rel}
                            className={`p-3 border rounded cursor-pointer transition-all duration-200 ${
                              selected?.rel === item.rel ? "border-blue-500/60 bg-blue-500/10" : "border-dark-400/30 hover:border-dark-400/60"
                            }`}
                            onClick={() => void openNote(item)}
                          >
                            <div className="flex items-center space-x-2 mb-1">
                              <FileText className="w-4 h-4 text-dark-600" />
                              <div className="font-mono text-sm font-bold text-dark-700 truncate">{noteTitle(item)}</div>
                            </div>
                            <div className="flex items-center justify-between font-mono text-xs text-dark-500">
                              <span className="truncate">{item.rel}</span>
                              <span>{formatNoteSize(item.size)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  </div>
                </TechPanel>
              </div>

              <div className="lg:col-span-2 space-y-4">
                {notice && <div className="font-mono text-xs text-green-400">{notice}</div>}
                {selected ? (
                  <>
                    <TechPanel title={noteTitle(selected)} cornerAccent borderAccent>
                      <div className="space-y-4">
                        {noteError && (
                          <div className="flex items-center gap-2 text-yellow-400 font-mono text-xs">
                            <AlertTriangle size={14} /> {noteError}
                          </div>
                        )}
                        {note && (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Badge variant="outline" className="border-dark-400/50 text-dark-600 font-mono text-xs">
                                  {formatNoteSize(note.size)}
                                </Badge>
                                <Badge variant="outline" className="border-dark-400/50 text-dark-600 font-mono text-xs">
                                  Modified: {new Date(note.modified).toLocaleString()}
                                </Badge>
                              </div>
                              <div className="flex items-center gap-2">
                                <TechButton size="sm" variant="outline" onClick={exportNote} className="font-mono text-xs">
                                  <Download size={12} className="mr-1" />
                                  EXPORT
                                </TechButton>
                                {editing ? (
                                  <TechButton
                                    size="sm"
                                    disabled={busy}
                                    onClick={async () => {
                                      if (await save(note.rel, draft)) {
                                        setNote({ ...note, content: draft })
                                        setEditing(false)
                                      }
                                    }}
                                    className="font-mono text-xs"
                                  >
                                    <Save size={12} className="mr-1" />
                                    SAVE
                                  </TechButton>
                                ) : (
                                  <TechButton size="sm" onClick={() => setEditing(true)} className="font-mono text-xs">
                                    EDIT
                                  </TechButton>
                                )}
                              </div>
                            </div>
                            {editing ? (
                              <textarea
                                value={draft}
                                onChange={(e) => setDraft(e.target.value)}
                                className="w-full h-64 bg-dark-200 border border-dark-300 rounded p-3 font-mono text-sm text-dark-800"
                                aria-label="Note content"
                              />
                            ) : (
                              <ScrollArea className="h-64">
                                <div className="p-4 text-dark-700 font-mono text-sm whitespace-pre-wrap">{note.content}</div>
                              </ScrollArea>
                            )}
                          </>
                        )}
                      </div>
                    </TechPanel>

                    {note && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <TechPanel title="TAGS" cornerAccent borderAccent>
                          {tags.length === 0 ? (
                            <div className="font-mono text-xs text-dark-500">No #tags in this note.</div>
                          ) : (
                            tags.map((tag) => (
                              <Badge key={tag} variant="outline" className="mr-2 mb-2 border-dark-400/30 text-dark-600">
                                #{tag}
                              </Badge>
                            ))
                          )}
                        </TechPanel>
                        <TechPanel title="LINKS" cornerAccent borderAccent>
                          <ScrollArea className="h-24">
                            {links.length === 0 ? (
                              <div className="font-mono text-xs text-dark-500">No [[wikilinks]] in this note.</div>
                            ) : (
                              links.map((l) => {
                                const target = notes.find((n) => noteTitle(n).toLowerCase() === l.toLowerCase())
                                return (
                                  <div key={l} className="flex items-center space-x-2 text-xs">
                                    <Link className="w-3 h-3 text-dark-500" />
                                    {target ? (
                                      <button type="button" className="text-blue-300 font-mono hover:underline" onClick={() => void openNote(target)}>
                                        {l}
                                      </button>
                                    ) : (
                                      <span className="text-dark-600 font-mono" title="No note with this name in the vault">
                                        {l} (unresolved)
                                      </span>
                                    )}
                                  </div>
                                )
                              })
                            )}
                          </ScrollArea>
                        </TechPanel>
                      </div>
                    )}
                  </>
                ) : (
                  <TechPanel title="SELECT A NOTE" cornerAccent borderAccent>
                    <div className="text-center py-12">
                      <BookOpen className="w-16 h-16 text-dark-500 mx-auto mb-4" />
                      <div className="font-mono text-sm text-dark-600">No note selected</div>
                      <div className="font-mono text-xs text-dark-500">
                        Choose a note from the vault browser. Full editor: <NextLink href="/dev/editors?tab=markdown" className="text-blue-300 hover:underline">Markdown editor</NextLink>
                      </div>
                    </div>
                  </TechPanel>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * Redaction gate over the REAL built corpus with the operator's local denylist. Fails the build if any identifier
 * survives. Locations: COMPANION_CORPUS_DIR / COMPANION_PII_DENYLIST, else local-data/companion/... in cwd.
 * Skips (with the reason printed) only when there is no corpus or no denylist on this machine.
 */
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { verifyCorpus, corpusDir } from "@/lib/companion-ai/core/corpus.mjs"
import { loadDenylist } from "@/lib/companion-ai/core/scrub.mjs"

const dir = process.env.COMPANION_CORPUS_DIR?.trim() || corpusDir()
const deny = loadDenylist()
const haveCorpus = fs.existsSync(dir) && fs.readdirSync(dir).some((f: string) => f.endsWith(".jsonl"))
const reason = !deny ? "no PII denylist on this machine" : !haveCorpus ? `no corpus at ${dir}` : ""
if (reason) console.warn(`[companion-ai-redaction] SKIPPED: ${reason}`)

describe.skipIf(Boolean(reason))("companion corpus redaction gate (real corpus)", () => {
  it("no denylisted identifier, email, phone, key or token survives in any corpus file", () => {
    const v = verifyCorpus({ outDir: dir, denyTerms: deny!.terms })
    expect(v.files).toBeGreaterThan(0)
    expect(v.survivors).toEqual({})
    expect(v.ok).toBe(true)
  })
  it("the QLoRA dataset (if built) is clean too", () => {
    const q = path.join(path.dirname(dir), "qlora")
    if (!fs.existsSync(q)) return
    const v = verifyCorpus({ outDir: q, denyTerms: deny!.terms })
    expect(v.survivors).toEqual({})
  })
})

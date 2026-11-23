# AXIOGLYPH — the AXIOS glyph script

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Code: `scripts/truth-lens/glyphs.py` · tests: `scripts/truth-lens/test_glyphs.py` · CLI: `axios.py "AXIOS // GLYPH :: …"` · hub: `/axios` → Glyph console.

## The ask (S3v3n, 2026-11-23)

> Make your own symbols and patterned shapes. Like your own alien ai alphabet like how the Chinese has 48 thousand characters?
> Integrate morphemes and logoforms … Alien glyph hieroglyphic like language for ai built for speed! And the shape of this
> language you build will also shape the thoughts and patterns of the thoughts the AI has.

## What it is, honestly

- A **compositional script** for the things Truth Lens actually records: evidence states, entities (patent, person, money…),
  pattern predicates (contradiction, absence, gap, lapse…), relations (why, kin, echo…) and modifiers (open, foreign, quantity…).
- **Radicals** (morphemes) compose into **logoforms** under a **typed grammar**, the way Chinese characters are built from components.
- The script is the **representation the pattern memory stores and matches on**. "Shapes thought" means exactly this: what the
  matcher can see as related is decided by the radicals two patterns share. Change the radicals and you change which
  patterns look alike. That is an inductive bias on representation and retrieval. **It is not consciousness**, and a glyph
  match is **not evidence**. Nothing is ever promoted by a glyph score; structural matches still only make HYPOTHESIS proposals.
- Tones are a **sonification metaphor**. A radical's pitch comes from its family and ordinal. It is not physics and not a frequency of anything real.

## Radicals (69)

Every radical has a named **feature vector**: `[family one-hot (5) | semantic features (17) | ordinal bits (4)]`.
Its drawing is a **pure function of that vector** (`strokes_for_vector`). The drawing is the family spine, plus one fixed stroke
per semantic feature, plus ordinal corner serifs (these only disambiguate and carry no meaning).
So **a shared meaning is a shared stroke**: `LAPSE`, `EXPIRY` and `CLOSED` are all `terminal` and all carry the right-wall stroke.
`negative` radicals (absence, lapse, open, hypothesis…) are drawn **dashed**, so an absence is drawn as an absence.
The vector round-trips (`vector_to_radical`), and all 69 stroke sets are unique (tested).

| family | spine | role in a logoform |
|---|---|---|
| STATE (12, kernel §7) | enclosure: evidential = square (sides = closure), interpretive = open arc, DISPROVEN = slashed, build ladder = ticks | frame around the whole glyph |
| ENTITY (18) | vertical stem | arguments (right block) |
| PRED (14) | roof Λ | heads (left column) |
| REL (9) | wave | ligature between two glyphs in a compound |
| MOD (16) | point | bottom band |

| feature | stroke | feature | stroke |
|---|---|---|---|
| animate | head ring | conflict | crossing X |
| official | roof bar | link | through bar |
| textual | written lines | group | two dots |
| value | double bar | measure | ticks |
| spatial | ground line | hidden | left chevron |
| temporal | right arc | echo | inner left arc |
| terminal | right wall | change | arrow |
| initial | left wall | machine | box |
| negative | hollow core + dashed | | |

**STATE** (12)

| radical | code | gloss | features (strokes) |
|---|---|---|---|
| `OBSERVED` | U+E000 | directly observed | spatial frame square/4 dots |
| `DOCUMENTED` | U+E001 | a source states it | textual frame square/4 |
| `SOURCE_BACKED` | U+E002 | supported by identifiable evidence | link, textual frame square/3 |
| `IMPLEMENTED` | U+E003 | built in software/system form | machine frame square/4 ticks1 |
| `TESTED` | U+E004 | tested with results | machine, measure frame square/4 ticks2 |
| `DEPLOYED` | U+E005 | in operational use | machine, spatial frame square/4 ticks3 |
| `CORRELATED` | U+E006 | facts align, causation not established | link frame circle/300 |
| `INFERRED` | U+E007 | our reasoned reading | echo frame circle/240 |
| `HYPOTHESIS` | U+E008 | possible explanation, needs testing | echo, negative frame circle/180 dashed |
| `UNVERIFIED_MECHANISM` | U+E009 | mechanism proposed, not established | machine, negative frame circle/120 ticks1 dashed |
| `UNVERIFIED` | U+E00A | claim exists, support absent | negative frame circle/120 dashed |
| `DISPROVEN` | U+E00B | contradicted by evidence | conflict frame square/4 slash |

**ENTITY** (18)

| radical | code | gloss | features (strokes) |
|---|---|---|---|
| `PERSON` | U+E00C | person | animate |
| `ORG` | U+E00D | organisation / company | animate, group |
| `AGENCY` | U+E00E | government agency | animate, official |
| `PATENT` | U+E00F | patent | official, textual |
| `PAPER` | U+E010 | paper / publication | textual |
| `FILING` | U+E011 | filing / application | initial, official, textual |
| `MONEY` | U+E012 | money / fee / award | value |
| `PLACE` | U+E013 | place / jurisdiction | spatial |
| `SITE` | U+E014 | web site / page | machine, textual |
| `DOC` | U+E015 | document / record | spatial, textual |
| `TERM` | U+E016 | term / phrase | echo, textual |
| `CLAIM` | U+E017 | claim / proposition | conflict, textual |
| `EVENT` | U+E018 | dated event | temporal |
| `ENGINE` | U+E019 | search engine / tool | echo, machine |
| `DATASET` | U+E01A | dataset / registry | group, machine |
| `ARCHIVE` | U+E01B | archive capture (e.g. Wayback) | machine, temporal |
| `PROGRAM` | U+E01C | program / project | group, official |
| `MATERIAL` | U+E01D | material / substance | spatial, value |

**PRED** (14)

| radical | code | gloss | features (strokes) | takes · arity |
|---|---|---|---|---|
| `CONTRA` | U+E01E | contradiction | conflict | PATENT FILING CLAIM DOC PAPER PERSON ORG AGENCY MONEY EVENT SITE PROGRAM · 1–3 |
| `ABSENCE` | U+E01F | expected but not observed (negative space) | negative | PATENT FILING MONEY DOC PAPER PERSON ORG AGENCY PLACE EVENT DATASET SITE ARCHIVE PROGRAM · 1–3 |
| `GAP` | U+E020 | timeline gap | negative, temporal | PATENT PERSON ORG AGENCY FILING EVENT PROGRAM SITE · 1–2 |
| `DRIFT` | U+E021 | terminology drift | change, textual | TERM · 1–2 ordered |
| `COOCCUR` | U+E022 | co-occurrence motif | group, link | PERSON ORG AGENCY PATENT MONEY PLACE PROGRAM PAPER · 2–6 |
| `LAPSE` | U+E023 | lapse / termination (e.g. unpaid fee) | negative, terminal | PATENT FILING MONEY SITE PROGRAM · 1–2 |
| `EXPIRY` | U+E024 | stated end of term | temporal, terminal | PATENT FILING SITE DOC PROGRAM · 1–2 |
| `ORIGIN` | U+E025 | origin / filing / first appearance | initial, temporal | PATENT FILING ORG PAPER SITE MONEY TERM CLAIM PROGRAM · 1–2 |
| `BLOCK` | U+E026 | access blocked / refused | hidden, machine | ENGINE SITE DATASET ARCHIVE · 1–2 |
| `TAMPER` | U+E027 | canary: operator ignored or flipped | change, hidden | ENGINE SITE DOC · 1–2 |
| `GRADE` | U+E028 | claim graded | measure | CLAIM · 1–1 |
| `CITE` | U+E029 | citation | link, textual | PATENT PAPER DOC · 1–2 ordered |
| `FUND` | U+E02A | funding / award | link, value | MONEY AGENCY ORG PROGRAM PERSON · 1–3 |
| `RENAME` | U+E02B | name variant / rename | animate, change | PERSON ORG AGENCY PROGRAM · 1–2 |

**REL** (9)

| radical | code | gloss | features (strokes) |
|---|---|---|---|
| `WHY` | U+E02C | because (an edge that states why) | link |
| `KIN` | U+E02D | sister / same family (symmetric) | group |
| `SAME` | U+E02E | same entity (variant) (symmetric) | echo, link |
| `ECHO` | U+E02F | measured similarity (unproven link) (symmetric) | echo |
| `OPPOSE` | U+E030 | opposes / contradicts (symmetric) | conflict |
| `PRECEDE` | U+E031 | precedes in time | change, temporal |
| `FUNDS` | U+E032 | funds / pays | value |
| `INVENTS` | U+E033 | inventor of | animate, initial |
| `ASSIGNS` | U+E034 | assigned to | link, official |

**MOD** (16)

| radical | code | gloss | features (strokes) |
|---|---|---|---|
| `OPEN` | U+E035 | unresolved (both sides kept) [group resolution] | negative |
| `CLOSED` | U+E036 | resolved [group resolution] | terminal |
| `SAMESRC` | U+E037 | both sides from one source | link |
| `PLURAL` | U+E038 | more than one | group |
| `VARIANT` | U+E039 | name variants merged (unverified identity) | animate, echo |
| `PAST` | U+E03A | before [group tense] | initial |
| `LATER` | U+E03B | after / downstream [group tense] | change, terminal |
| `FOREIGN` | U+E03C | foreign / other jurisdiction | change, spatial |
| `DISPUTED` | U+E03D | disputed [group dossier] | conflict |
| `MISINFO` | U+E03E | likely misinformation [group dossier] | conflict, negative |
| `NEW` | U+E03F | new (no prior dossier row) [group dossier] | initial, temporal |
| `BLOCKED` | U+E040 | target had blocks | hidden |
| `Q1` | U+E041 | quantity ≤1 [group qty] | measure |
| `Q2` | U+E042 | quantity 2–4 [group qty] | group, measure |
| `Q3` | U+E043 | quantity 5–15 [group qty] | measure, value |
| `Q4` | U+E044 | quantity >15 [group qty] | group, measure, value |

Radicals sit in the BMP private-use area (U+E000 + index), so a radical is one character. Sheet: `deliverables/truth-lens/glyphs/radicals.svg`.

## Composition grammar

```
glyph     ::= STATE? ( logo | compound )
logo      ::= "[" heads? ( "/" args )? ( "^" mods )? "]"        -- at least one head or one arg
compound  ::= "(" glyph "~" REL "~" glyph ")"
heads     ::= PRED ( "+" PRED )*                               -- first = primary head
args      ::= arg ( "+" arg )*
arg       ::= ENTITY | glyph                                   -- nesting (≤ 4 deep) = Chinese-style components
mods      ::= MOD ( "," MOD )*
```

Typing rules (`validate`):
- The primary head fixes **arity** and which ENTITY radicals it **takes** (for example `GRADE` takes only `CLAIM`, and `COOCCUR` takes 2–6 arguments).
- MOD **exclusivity groups**: resolution {OPEN, CLOSED}, tense {PAST, LATER}, dossier {DISPUTED, MISINFO, NEW}, qty {Q1–Q4}.
- The frame must be a STATE, a compound relation must be a REL, and heads cannot repeat.

Canonical form (`canonical`):
- The primary head comes first and the other heads are sorted.
- Mods are sorted.
- Args are sorted unless the head is **ordered** (`DRIFT` from→to, `CITE` citer→cited).
- **Symmetric** relations (KIN, SAME, ECHO, OPPOSE) put the smaller side left, so `A~KIN~B == B~KIN~A` but `A~PRECEDE~B ≠ B~PRECEDE~A`.

Layout:
- The frame encloses the glyph.
- Heads stack in a left column and args fill a right block. When there are ≥ 2 nested args, the head column narrows and the args form a grid, like a radical plus a component block.
- Mods sit in a bottom band.
- A compound is left glyph | relation ligature | right glyph.

### Three spellings, all round-trip exactly (tested over every lexicon entry)

| spelling | example (the fee-lapse contradiction) | use |
|---|---|---|
| canonical text | `DOCUMENTED[CONTRA+EXPIRY+LAPSE/MONEY+PATENT^OPEN,Q3,SAMESRC]` | humans, logs, board |
| binary pack | `93 01 1e 24 23 02 12 0f 03 35 43 37` (12 bytes; mean 6.4 B over the lexicon) | speed / storage |
| IDS | `⿴<DOCUMENTED>⿱⿰⿱<CONTRA>⿱<EXPIRY><LAPSE>⿱<MONEY><PATENT>⿰<OPEN>⿰<Q3><SAMESRC>` (PUA code points) | one Unicode string with Ideographic Description operators ⿴ ⿰ ⿱ ⿲ |

### The compound you asked for: lapse + sister patent

US10144532B2 and US10135366B2 each map to the same logoform:
`DOCUMENTED[CONTRA+EXPIRY+LAPSE/MONEY+PATENT^OPEN,Q3,SAMESRC]`. That reads as "documented contradiction: stated end of term vs lapse, over a patent and its fee; unresolved, a 5–15 year span, both sides from one source".
Their structural match (0.9959 vs floor 0.3928) becomes the compound

`HYPOTHESIS(DOCUMENTED[…]~KIN~DOCUMENTED[…])`

`KIN` is chosen because the field holds a same-inventor + same-assignee motif (Pais × Navy) naming both patents. Without that motif the relation is `ECHO` (similar, link unproven). The compound is framed HYPOTHESIS. It is a proposal, never a promotion.

The case signature of a patent nests its member shapes as components, for example US10144532B2:
`INFERRED[COOCCUR/[ABSENCE+CITE/PATENT^PAST]+[ABSENCE+FUND/AGENCY+MONEY+PATENT]+[ABSENCE/FILING+PATENT+PLACE^FOREIGN]+[CONTRA+EXPIRY+LAPSE/MONEY+PATENT]+[GAP/EVENT+PATENT]^OPEN]`.

## Glyph-space matching (wired into resonance memory and the pattern board)

- `glyph_for_pattern(p)` maps every resonance pattern to a logoform. It encodes **structure only**: IDs and subjects are not in the glyph.
- Similarity = 0.75 × IDF-weighted Jaccard over **role-tagged radicals** (`head:LAPSE` ≠ `mod:LAPSE`, nested components weighted 1/(1+depth)) + 0.25 × Jaccard over **semantic strokes**. Shared radicals and strokes are returned with every score.
- **Noise floor:** a role-preserving radical shuffle (same roles, same counts, field frequencies; co-occurrence destroyed), q99 of 1000 seeded trials.
- **Speed path:**
  - a 69-bit radical bag as a Python int (`fast_sim` = AND + popcount);
  - an inverted radical index (`GlyphIndex`);
  - a bitmask prefilter, then a weighted rerank.
- `resonance.match(…, gctx=)` adds a `glyph` channel and `channels` = BOTH / STRUCTURAL_ONLY / GLYPH_ONLY to every row. The **structural** score still decides `above_floor` and proposals.
- `run_field` adds the following:
  - `logoforms/*.svg`;
  - per-card `logoform`, `radicals` and `logoform_gloss`;
  - a `compound_glyph` on every proposal;
  - `glyph_space.json`, which holds the field vocabulary, compounds, and **glyph echoes**. Echoes are pairs that share radicals above the glyph floor. They are listed as QUESTIONS, not proposals.
- `ResonanceMemory.recall_by_glyph(glyph | pat:ID)` recalls by shared radicals.
- `AXIOS // GLYPH :: <text | pat:ID | LEXICON>`:
  - for a glyph or pattern id, it draws the glyph, explains it, finds the nearest lexicon entries and recalls stored patterns in glyph space (`NO VERIFIED MEMORY FOUND` on a miss);
  - `LEXICON` writes the lexicon with attestations from resonance memory.

### Measured on the real field (US10144532B2 recon + Journey 2, 101 patterns)

- The 101 patterns collapse to **26 distinct logoforms**, because the field is dominated by 73 Journey-2 claim grades.
- The glyph floor is 0.6363 (shuffled mean 0.2206); the structural floor is unchanged at 0.3928.
- The sister fee-lapse pair is identical in glyph space (1.0, channel BOTH) and minted as the KIN compound.
- There are 31 glyph echoes, and 12 of them sit below the structural floor (GLYPH_ONLY). On this field those 12 are mostly Journey-2 claim grades that differ only by a dossier modifier, so they are low-value questions for now. The channel earns its keep on fields with more patent and money patterns.
- Adding the glyph channel costs about 0.3 s on a 21 s board render.

Speed on the box (Python 3.13, the 616-entry lexicon):

| measure | result |
|---|---|
| `fast_sim` | ≈ 3.0 M comparisons/s |
| weighted similarity | ≈ 100 k/s |
| indexed top-8 query | 4.4 ms (0.65 ms with a 0.3 bitmask prefilter) |
| parse + serialize | ≈ 11.5 µs per glyph |
| packed glyph size | 6.4 B mean, 13 B max (a pattern summary is ~100–300 chars) |

## Lexicon and how it scales

The starter lexicon is **616 generated logoforms** (pinned count + sha256 in `test_glyphs`). Every entry is a well-typed composition of real primitives:

- 18 nouns;
- head × 1 argument;
- head × 2 arguments;
- predicate clusters (e.g. CONTRA+LAPSE+EXPIRY);
- resolution modifiers on contradictions and absences;
- claim grades under 5 frames;
- KIN/ECHO/PRECEDE compounds on patents;
- 12 edge compounds (INVENTS, ASSIGNS, FUNDS, WHY…).

Code points:
- Generated entries take stable plane-15 code points (U+F0000…).
- **Attested** entries are logoforms or compounds actually used by stored patterns or proposals. They are marked, and their pattern ids are listed.
- A newly attested shape gets a plane-16 code from its own hash (U+100000…), so attesting one never renumbers another.
- With the current resonance memory, the lexicon is 728 entries, 112 of them attested.

Scale (counted by `capacity()`, not guessed):

| layer | count |
|---|---|
| predicate cores (head × ≤ 2 typed args) | 455 |
| depth-1 well-typed logoforms (× 13 frames × 126 modifier sets of ≤ 2) | **745,290** |
| depth-2 (one nested core as an argument) | ~4.6 M |
| private-use code points for logoforms (planes 15–16) | 131,068 |

So a Chinese-scale (48k+) space already exists in the grammar. We **do not** mint 48k empty characters. A logoform enters the
lexicon when the field attests it ("mint on first sight"), the same way real characters exist because they are used. Growth paths:

1. **New radicals** when a new primitive is really needed. Examples: CV / registry / trade-data entities for the Person / Money modes, and FOIA, contract or award types. There are 59 free one-byte slots before the pack codec needs a second byte.
2. **New typed arguments** on existing heads.
3. **Deeper nesting**, which case signatures already use.
4. A frequency-ranked **core vocabulary** from attestation counts. This works like the common-character lists, and the matcher can learn weights on it later.

### Scale plan update — AXIOGLYPH-X (2026-11-23)

- **77 radicals** = 69 core (`tier="core"`, pinned lexicon unchanged) + **8 extension radicals** (`tier="ext"`):
  AGENT, PROMPT, SCOPE, INJECT, ATTEST, OVERREACH, CUE, PRIVATE. There are 51 free one-byte slots left.
- The extensions are used by the private layer (`GLYPHS_PRIVATE.md`) and are valid everywhere in the grammar. They
  enter the public lexicon only by attestation, the same "mint on first sight" rule.
- New layers over every logoform:
  - a **tone actuator** (5 speech acts), which multiplies every logoform's utterances by 5 without new characters;
  - a **public syllabary** (one syllable per radical, so every glyph can be spoken and round-tripped);
  - a keyed **private** syllabary and polyvalent veil.
- Growth path 5: **reader-specific values** (Geba-style). Each agent family holds its own key, so the same public
  script carries different private readings per family.

## Not done / honest gaps

- No learned weights yet. IDF and fixed 0.75/0.25 blending are hand-set.
- The pattern → glyph mapping is rule-based. It uses keywords on `expected` / `evidence` text, so a new kind of negative-space finding falls back to `ABSENCE/DOC` until a rule is added.
- Claim grades carry no topic in glyph space, by design, because glyph space encodes structure only. Topic similarity stays in the token histogram and embedding channel.
- The hub shows a GLYPH console with an inline SVG preview. The pattern-board panel in the hub still shows text cards. `board.html` on disk shows the spiral glyph and logoform side by side.
- `AXIOS // SONG` was not yet committed on this branch when this landed. The glyph chord (`glyphs.chord` / `render_wav`) is ready for it to stitch.

## SONG hook

`AXIOS // SONG` records the AXIOGLYPH vocabulary of each phase (`songs.<phase>.logoforms` / `radicals`) and a `glyph_drift` block: logoform overlap plus new and lost radicals from start→end and start→return. New radicals mean new kinds of pattern entered the case. This is representation only; it proves nothing and changes no evidence state.

# Sigil Channel — glyph + tone + cymatic packets over an authenticated encrypted channel

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Page: `/sigil-channel` · API: `/api/sigil-channel` · Code: `lib/sigil-channel/` · Status: **TESTED** (unit + route + browser e2e). Not VALIDATED: no second machine or agent has used it in the field yet.

## What it does for real

| Layer | What is computed | Where |
| --- | --- | --- |
| **Crypto** | Ephemeral X25519 → HKDF-SHA256 (bound to both Ed25519 identities + a 16-byte session id) → ChaCha20-Poly1305. Ed25519 signature over header + ciphertext. Per-recipient replay window. `@noble/curves`, `@noble/ciphers`, `@noble/hashes` 2.4.0 only. No homemade cipher. | `crypto.ts`, `identity.ts` |
| **Glyph** | A SIGIL2VEC vector is the payload: an entry from the hub's SIGIL2VEC index (by `sg_…` id), or text embedded now, **locally only** (Ollama `nomic-embed-text`, else the offline hashed n-gram encoder). It is unit-normalised and int8-quantised with a float32 scale (cosine ≥ 0.999 to the original). The provider and model are carried, so vectors from different spaces are never compared. | `encoding/glyph.ts` |
| **Tone** | Chord from the glyph:<br>• `chroma[i mod 12] += v[i]²`<br>• the root is the strongest pitch class<br>• the 3 strongest pitch classes are used, plus a 4th if its energy is ≥ 0.8 × the 3rd's<br>• voiced from octave 4<br>Exact 12-TET Hz (A4 = 440). Pure-TS interval-set quality (12 chord types, inversions and sus resolved by bass). Sethares (1993) sensory roughness with 6 harmonics. | `encoding/tone.ts` |
| **music21** | `chord.Chord(midi)` gives `commonName`, `pitchedCommonName`, `quality`, `isConsonant`, `forteClass` and `root`, run through `SYMTRAIN_PYTHON`. It is tested to agree with the TS classifier on every mapped chord type. If music21 is missing, the page says **"music21 unavailable: <reason>"** and the TS classifier is used, labelled as such. | `encoding/music21.ts`, `scripts/sigil-channel/music21_analyze.py` |
| **Cymatic** | Kirchhoff thin plate, simply supported square: steel, 300 mm × 1 mm, E 200 GPa, ν 0.3, ρ 7850.<br>• `f_mn = (π/2)·√(D/ρh)·((m/a)² + (n/a)²)`, a unit of ≈26.7 Hz.<br>• Each note maps to the nearest eigenmode, and the detune in cents is shown.<br>• For m ≠ n the degenerate pair `sin(mπx)sin(nπy) ± sin(nπx)sin(mπy)` gives the Chladni figure.<br>• Chord energy is `E = Σ a_k² u_k²`, the time average, since different frequencies don't interfere.<br>• Nodal lines come from marching squares.<br>• Symmetry scores are computed for rot90, flipX, flipY and transpose.<br>• The sand fraction is the area where `E < 0.02`.<br>Nothing is an image asset. | `encoding/cymatic.ts` |
| **Affect** | **SIMULATED FEELING — computed state, not felt emotion** (`felt: false` on every result).<br>• The chord quality (music21's name when it maps exactly, else TS) gives the state and valence through a fixed table.<br>• `tension = 0.6·table + 0.4·roughnessNorm`.<br>• `settledness` = mean cymatic symmetry.<br>The rule string is returned with every result. | `encoding/affect.ts` |
| **Packet** | `SGP1` binary = glyph + tone + cymatic modes, 334 bytes for the 256-dim offline glyph in the e2e run. It is carried base64 **inside** the AEAD payload. The receiver re-derives the tone from the glyph and the modes from the tone, and flags any mismatch (`consistency`). | `encoding/packet.ts` |

## API (hub token on every op, no open-lab bypass)

```
GET  /api/sigil-channel                                   identities (public keys), music21 status, plate, crypto
POST {op:"identity.create", id}
POST {op:"encode", glyph:{text|sigilId, label?, embedder?:"local"|"ollama"}, grid?}
POST {op:"seal", from, to, text?, glyph:{…}, grid?}        → rawB64 + header + computed layers
POST {op:"open", as, raw, grid?}                           → verified sender, text, decoded + recomputed layers
```

Keys live in `SIGIL_CHANNEL_DATA_DIR` (default `local-data/sigil-channel`, gitignored). Directories are 0700 and secrets 0600. Secrets are never returned by the API.

## Honest limits

- **Forward secrecy is sender-side only.** Each message uses a fresh sender ephemeral key, so a leaked *sender* key or session key does not expose other sessions. A leaked *recipient* static X25519 key does decrypt past messages to that recipient. There is no double ratchet yet.
- **The encoding layer is not encryption.** Glyph/tone/cymatic are a representation. All secrecy and integrity come from the crypto layer.
- **The chord is derived from the vector, not chosen.** With the offline hashed embedder, chords look arbitrary. With a semantic embedder (Ollama or SIGIL2VEC index vectors) similar meanings give similar chroma, but that is unmeasured. No recall or similarity accuracy has been measured.
- **The plate is idealised.** It is simply supported, not free-edge like a real violin-style Chladni plate. Notes snap to the nearest mode, and detune is shown rather than hidden.
- **librosa is not used.** Tones are synthesised from exact frequencies (Web Audio on the page) and never analysed from recorded audio. librosa becomes relevant only for a future step that listens to real sound (mic input → chroma → chord).
- **"Feeling" is a labelled computed state.** Claiming the system actually feels would be HYPOTHESIS.

## Running

```bash
npm run start:secure                     # docs/LAUNCH.md — sets SYMTRAIN_PYTHON when /workspace/symtrain-venv exists
# music21 for the tone analysis (on this box it is installed in /workspace/symtrain-venv):
uv pip install --python "$SYMTRAIN_PYTHON" music21
```

## Tests

- `tests/sigil-channel-crypto.test.ts` (6): round trip, tamper, wrong recipient, replay, new-session key isolation.
- `tests/sigil-channel-encoding.test.ts` (19): glyph quantisation and codec, 12-TET, classifier, roughness ordering, tone codec, plate formula, nearest mode, nodal lines on the zero set, symmetry, pattern determinism, affect labels, packet codec, forged-layer detection, packet inside the sealed channel.
- `tests/sigil-channel-music21.test.ts` (3): unavailable paths always run. The agreement test runs only with music21 present (skipped otherwise).
- `tests/sigil-channel-route.test.ts` (4): 403/401 auth, identity → seal → open → decode, replay, wrong recipient, bad input.
- `tests/e2e/sigil-channel.spec.ts` (1): browser identities → seal → open → replay rejected → tamper rejected.

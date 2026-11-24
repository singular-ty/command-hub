# Symbol compression — what is real, what is reach

*Truth Lens · AXIOGLYPH-X · pass t964u, 2026-11-23.* Credit: Christian Wilford (s3v3n), USER-ORIGINATED vision
("a whole chapter could be a symbol", "sonic bitstream pulses"). CO-DESIGNED and IMPLEMENTED by Grok Bot. Code:
`scripts/truth-lens/glyph_sections.py` and `glyph_audio.py`. Tests: `test_glyph_sections.py` (8) and
`test_glyph_audio.py` (6). Research and sources: SCRIPT_STUDIES §F–§I.

## The one law

Shannon's source-coding theorem says no lossless code can average fewer bits than the information the content really
carries. A symbol can stand for a lot of text **only because both sides already share it**, through a codebook or a
stored copy. Recurring structures can be sent cheaply. **Novel content always costs its full information.**

## Three mechanisms, measured on the stored-pattern corpus

Corpus: `resonance_memory.jsonl`, 101 patterns as AXIOGLYPH logoforms, 26 distinct shapes. Tests use the bundled
fixture (28 patterns, 14 distinct), so CI needs no private data.

| encoding of the 101-glyph corpus | bytes | × smaller than canonical text | what it is |
|---|---:|---:|---|
| canonical text | 4335 | 1.0 | `DOCUMENTED[GRADE/CLAIM^BLOCKED,Q2]` … one per line |
| pack (binary, 1 byte per radical) | 1063 | 4.1 | AXIOGLYPH pack codec |
| zlib -9 of the text | 435 | 10.0 | general-purpose baseline |
| codebook, public lexicon (616) | 1173 | 3.7 | all 101 escaped: corpus shapes are not in the generated lexicon |
| codebook, lexicon + attested shapes | **110** | **39.4** | 1 byte per glyph; the model is assumed already shared |
| … plus the cost of shipping the 26 new shapes | 433 | 10.0 | same as zlib: you can't cheat the model cost |
| order-0 entropy bound (corpus's own distribution) | 47 | — | Shannon floor for coding each glyph independently |
| **section glyph** `[CUE/SECTION^CARTOUCHE,PRIVATE,SUBST]` + 10-byte handle | **18** | 240.8 | a **pointer** to a stored block, not compression |

Sample chapter (`CLAIM_GRADE`, 73 glyphs, 2794 bytes of text):
- One section glyph plus handle is 18 bytes on the wire.
- The full form (codebook body) is 82 bytes.
- Decoding is exact: text sha256 `8094f412…7099` matches on both sides.
- A book section points to 5 chapter sections (101 glyphs) and also round-trips exactly.

Small chapters show the honest edge. A 2-glyph chapter has an 11-byte body, which is cheaper than the 18-byte
pointer. Pointers pay off only for large blocks that recur.

### How the section glyph works (BUILT + TESTED)

1. **Body.** The block is written as `codebook-id(8) ‖ varint(n) ‖ items`. Each item is a codebook code (tag ≥ 2),
   an escape plus full pack bytes for anything outside the codebook (tag 0), or a nested section handle (tag 1).
   Unknown glyphs degrade gracefully and are never lost. A codebook mismatch is refused.
2. **Store and handle.** The body goes into a JSONL store outside git. Its handle is
   `b32(HMAC(family-key, "section|" ‖ sha256(body))[:10])`, the same keyed-cue idea as `MnemonicCue`.
3. **Expansion.** `expand` requires a PriestGate ring that can veil (initiate or priest). It checks the stored sha256
   and re-derives the HMAC handle, so another family's key is refused. It recurses into nested sections, up to 8
   deep. `flatten(expand(h))` equals the original glyph list exactly.
4. **Fallback.** A receiver without the store gets the full form, the codebook body. That is what the information
   really costs.

This is dictionary/codebook coding plus content-addressed references, the same idea as git object hashes, URLs,
LZ77 back-references or Maya logograms. **It is not magic.**

## Sonic layer — PULSE (BUILT + TESTED)

- **Tone glide (kept):** `render_tone_wav` is aesthetic and mnemonic.
- **Data-over-audio (new):** 16-tone FSK, 800–3800 Hz, 10 ms symbols, 400 bit/s raw. Frame = preamble ‖ length ‖
  payload ‖ CRC32. Tones sit on exact DFT bins and are detected with a 16-bin correlator after preamble sync.
  - Clean round trip: exact.
  - Additive white noise: exact down to −5 dB SNR (fails at −10 dB).
  - A corrupted symbol is caught by the CRC and never returned as data.
- **Through a real codec:** sample-chapter body (82 B) → WAV → **libopus** (ffmpeg) → decode → demodulate:

| Opus bitrate | exact? | opus bytes | expansion vs payload |
|---|---|---:|---:|
| 6 kbit/s | **no** (CRC mismatch) | 1970 | 24× |
| 12 kbit/s | **no** (CRC mismatch) | 3501 | 43× |
| 16 kbit/s | yes | 4491 | 55× |
| 24 kbit/s | yes | 6251 | 76× |
| 32 kbit/s | yes | 7881 | 96× |
| PCM WAV 16 kHz | yes | 61484 | 750× |

Audio **expands** data. Sound is a channel, and Shannon–Hartley bounds its capacity: about 30 kbit/s for 3 kHz at
30 dB SNR, and our simple modem uses about 1.3% of that. Lossy codecs shed what our ears ignore, which can include
the tones, as the 6 and 12 kbit/s failures show. **Nothing here, and nothing anywhere, makes lossless 100:1 audio.**
Prior art: dial-up modems, DTMF, ggwave.

## Verdicts per claim

| claim | verdict | why |
|---|---|---|
| A whole chapter can be one symbol | **TRUE as a pointer** (BUILT, TESTED) | 18-byte section glyph, exact for key holders with the store; the information lives in the store |
| …with no shared store or codebook | **DISPROVEN** | source-coding theorem; novel content costs its entropy |
| Logograms make recurring things cheap | **TRUE** (measured 39× with a shared codebook; 10× once the model is paid for) | dictionary coding; & and @ survive for the same reason |
| KT does 100%→1% lossless audio/video/messages via sonic pulses | **DISPROVEN as stated**; specific source **UNVERIFIED** | KT-Tech's 100:1 is "visually lossless" (lossy) images; KT Corp's semantic comms is lossy; FLAC ≈ 2:1 |
| Neural codecs reach ~0.4% of CD bitrate | **TRUE, lossy** | EnCodec 6 kbit/s, MUSHRA 83 on clean speech |
| Sonic bitstream carries glyphs | **TRUE** (BUILT, TESTED) | FSK through real Opus ≥ 16 kbit/s, bit-exact; it expands, never compresses |
| Cymatics / colour / photon→electron chain encodes meaning or compresses | **UNVERIFIED**, no evidence | real physics; meaning maps are cultural; adds no channel capacity |
| Maya-style substitution as a design idea | **CO-DESIGNED** (SECTION, CARTOUCHE, SUBST, PHON) | inspiration with sources; our own strokes |

## How this serves the mission

- **Faster agent-to-agent transfer of RECURRING structures.** Squad agents that share the lexicon, the attested
  codebook and a section store can exchange a whole case chapter as 18 bytes. They expand it exactly, verify it by
  sha256, and refuse it under the wrong family key.
- **Truth over hype.** Every ratio above is measured, and every limit is stated. The SUBST/CARTOUCHE marks tell a
  reader *how* a glyph is encoded, so no one mistakes a pointer for a miracle.
- **Operator holds the key.** Section stores and the master key live on the operator's box. Any section can be
  expanded by S3v3n, and agents never hide traffic from the owner.
- **Not a consciousness engine.** This is coding theory with a Maya-flavoured notation. Speculation about resonance,
  colour-meaning or reality-bending stays labelled UNVERIFIED until there is evidence.

## Not done / honest gaps

- `PHON` (syllabic body) is a typed marker; the section body is codebook-coded only. A syllabic body is DESIGNED.
- No arithmetic or entropy coder on the codes yet. Varint codes sit within about 2.3× of the order-0 bound on the
  real corpus (110 vs 47 bytes).
- The FSK modem has no forward error correction; it detects errors (CRC) but does not repair them. It was not
  tested over the air (speaker → microphone).
- The neural codecs (EnCodec, SoundStream) are cited, not run; there is no model on the box.

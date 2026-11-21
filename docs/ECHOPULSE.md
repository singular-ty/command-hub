# Operation EchoPulse — signal analysis pipeline

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

EchoPulse takes a recorded artifact, keeps its original bytes, measures it, and publishes what it measured. It never makes up a location, a confidence score or a classification.

```
artifact upload ─▶ hashed original (compute-fabric artifact) ─▶ parse/normalize ─▶ features
   ─▶ anomaly detection ─▶ EchoPulse events (OBSERVED) ─▶ local event store + WhisperMesh summary
   ─▶ Kepler dataset (located events only) ─▶ /echopulse console
```

## Maturity

| Stage | Code | Maturity | Evidence |
|---|---|---|---|
| pcap / pcapng ingest (Ethernet, VLAN, SLL, raw IP; IPv4/IPv6; TCP/UDP/ICMP) | `lib/echopulse/ingest/pcap.ts` | **TESTED** | 4 Wireshark public captures; packet and protocol counts asserted |
| WAV ingest (PCM 8/16/24/32, float 32/64, EXTENSIBLE) | `ingest/wav.ts` | **TESTED** | Wikimedia Commons DTMF file; Commons SHA-1 matched |
| SigMF / raw IQ ingest (ci16, cf32, ci8, cu8) | `ingest/iq.ts` | **TESTED** | CAMRAS Dwingeloo SLIM capture, 437.2 MHz, 1 Msps |
| Telemetry CSV/JSON (timestamp/lat/lon/metric column detection) | `ingest/telemetry.ts` | **TESTED** | USGS 2.5+ week feed snapshot, 327 rows |
| Logs (Apache, ISO, syslog) | `ingest/logs.ts` | **TESTED** | loghub Apache_2k: 1405 notice, 595 error |
| DSP: FFT, Welch, peaks, band energy, centroid, flatness, spectrogram | `lib/echopulse/dsp.ts` | **TESTED** | known-answer tests on TEST SIGNALs plus scipy parity |
| Spectral peaks vs scipy.signal.welch | `scripts/echopulse/parity_check.py` | **TESTED** | DTMF within 0.5 Hz; SLIM top-3 within 1 FFT bin |
| DTMF rule label (two peaks ±1.5% of the ITU-T Q.23 pair) | `analyze.ts` | **TESTED** | public file → `dtmf:9`; 2600 Hz TEST SIGNAL → `unknown` |
| Anomalies (robust MAD z ≥ 3.5; plain z-score fallback, labeled) | `dsp.ts detectOutliers` | **TESTED** | flags pcap inter-arrival gaps, USGS `mag`, log rate |
| Event store + WhisperMesh summary (`postTeamMessage`, channel `system`) | `lib/echopulse/events.ts` | **TESTED** | bus messages hold metadata only; the full event stays in the local store |
| API `/api/echopulse` (fail-closed `requireHubAuth`) | `app/api/echopulse/route.ts` | **TESTED** | route test: 401 without a token; WAV upload → artifact + event |
| Console `/echopulse` | `app/echopulse/page.tsx` | **TESTED** (browser) | `tests/e2e/echopulse-kepler.spec.ts`: headless Chromium uploads `dtmf9.wav`, panel shows `dtmf:9`, the SHA-256 and `confidence: not computed`; API cross-checked |
| Live SDR capture | — | **MISSING / UNTESTED** | see below |
| tshark / dissector-level decode | — | **MISSING** | only port-table application labels (`well-known-port-table`) |
| Modulation recognition | — | **MISSING** | needs a labeled corpus; no classifier ships, so no confidence is shown |

## Evidence rules

- Every computed event is **OBSERVED**. `classification.confidence` is `null` unless a method computes it, and none does today. Rule-based labels name their method.
- **Timestamps** come from the artifact (pcap record, SigMF `core:datetime`, data column, log line). If the artifact has none, `timestampOrigin: "ingest-time"`. Syslog lines have no year, so they get `null` unless the operator gives `logYear`.
- **Location** comes only from SigMF `core:geolocation` or the data's own latitude/longitude columns (`origin: "data-column"`). There is no IP geolocation and no guessing.
- **Provenance** on each event: artifact id, SHA-256, filename, source, `echopulse-0.1.0`.
- `hold: HOLD_VYRNA_UNSYNC`, `lattice_sync: false`. Events do not enter the lattice.
- **Synthetic signals** are created in test code, labeled **TEST SIGNAL**, and never stored as observations.

## Test data

Public samples are listed with URL, license and SHA-256 in `tests/fixtures/echopulse/SOURCES.md`. They were retrieved 2026-11-15 around 02:50 EST, and the tests re-check each hash. The scipy reference values are in `tests/fixtures/echopulse/scipy_reference.json`:
- DTMF peaks: 852.09 Hz and 1477.08 Hz.
- SLIM peaks: 437 259 598.97, 437 266 978.08 and 437 199 729.46 Hz.

Tests: `echopulse-dsp` (12), `echopulse-ingest` (15), `echopulse-pipeline` (9), `echopulse-parity` (2) and `echopulse-kepler-routes` (3 EchoPulse cases).

## Not yet testable — and what testing needs

| Item | Why it is untested | Requirements |
|---|---|---|
| Live SDR capture (RTL-SDR, HackRF, USRP) | No radio is attached to this box | SoapySDR plus a device driver on a node, a capture adapter that writes SigMF (data + meta with `core:datetime`, `core:frequency`, `core:sample_rate`) into this pipeline, and a known transmitter or beacon to check against |
| Location for RF captures | Public captures have no `core:geolocation` | A capture node that records its own GNSS fix into SigMF |
| Protocol dissection beyond port labels | No tshark on the hub path | tshark on the node, plus parity tests against Wireshark's own dissection of the same captures |
| Map layer for located events in a browser | Fixtures uploaded in e2e carry no coordinates; also MapLibre basemap/points did not paint in headless Chromium: the hub CSP `worker-src 'self'` blocks MapLibre's blob worker (pre-existing; affects the legacy Kepler page too, CSP not changed here). The surface still reports the computed point count (89 PTS). | Upload a located artifact (USGS CSV) in e2e and allow MapLibre's worker in the CSP (`worker-src 'self' blob:`), an operator security decision |
| Live hub on :3000 | The running :3000 instance serves the public tree, not this private branch | Deploy the private main build |

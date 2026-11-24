/**
 * SHDL · Photon-Qudit Gate — d-level (qudit) state-vector SIMULATOR (spec §15, §29; Phase 10).
 *
 * TRUTH LABEL: classical numerical simulation of qudit gates. TESTED as software. It does NOT
 * create, control or measure photons, and nothing here is quantum hardware. Any physical /
 * quantum mechanism is UNVERIFIED until real single-photon or coherent-state hardware is used.
 *
 * Gates (ω = e^{2πi/d}):
 *   X |j⟩ = |j+1 mod d⟩            (generalised Pauli shift)
 *   Z |j⟩ = ω^j |j⟩                 (generalised Pauli clock)
 *   F |j⟩ = d^{-1/2} Σ_k ω^{jk} |k⟩  (d-dimensional Fourier gate; maps the Z eigenbasis to the X eigenbasis)
 *   CSUM |j,k⟩ = |j, k+j mod d⟩      (controlled-SUM, qudit CNOT)
 *   CZ   |j,k⟩ = ω^{jk} |j,k⟩        (controlled-phase "CPF" — the operation the 2026-02-28 TU Wien
 *                                     four-state photon gate source describes, here only simulated)
 *
 * Source lineage: operator's 2026-02-28 ChatGPT thread (four-state photon gate article → ΣC²-L ►
 * ΣC³-L ► PHOTON-QUDIT GATE), reconstructed in singular-ty-engines docs/SHDL_SPEC.md §15/§29.
 * See /workspace/deliverables/photon-qudit/RECOVERY.md.
 *
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export const QUDIT_SIM_LABEL = "CLASSICAL SIMULATION of qudit gates — software TESTED; physical quantum mechanism UNVERIFIED" as const

// ----------------------------------------------------------------------------- complex numbers
export type C = { re: number; im: number }
export const c = (re: number, im = 0): C => ({ re, im })
export const cAdd = (a: C, b: C): C => ({ re: a.re + b.re, im: a.im + b.im })
export const cMul = (a: C, b: C): C => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re })
export const cConj = (a: C): C => ({ re: a.re, im: -a.im })
export const cAbs2 = (a: C): number => a.re * a.re + a.im * a.im
export const cScale = (a: C, s: number): C => ({ re: a.re * s, im: a.im * s })
/** e^{iθ} */
export const cExpi = (theta: number): C => ({ re: Math.cos(theta), im: Math.sin(theta) })
/** ω^k for dimension d, with k reduced mod d so exact values stay exact-ish. */
export function omega(d: number, k = 1): C {
  const m = ((k % d) + d) % d
  return cExpi((2 * Math.PI * m) / d)
}

// ----------------------------------------------------------------------------- matrices
export type Matrix = C[][]

function checkDim(d: number) {
  if (!Number.isInteger(d) || d < 2 || d > 64) throw new Error(`qudit dimension must be an integer 2..64 (got ${d})`)
}

export function zeros(r: number, k = r): Matrix {
  return Array.from({ length: r }, () => Array.from({ length: k }, () => c(0)))
}
export function identity(n: number): Matrix {
  const m = zeros(n)
  for (let i = 0; i < n; i++) m[i][i] = c(1)
  return m
}
export function matMul(a: Matrix, b: Matrix): Matrix {
  const n = a.length, k = b.length, p = b[0].length
  if (a[0].length !== k) throw new Error("matMul dimension mismatch")
  const out = zeros(n, p)
  for (let i = 0; i < n; i++)
    for (let l = 0; l < k; l++) {
      const x = a[i][l]
      if (x.re === 0 && x.im === 0) continue
      for (let j = 0; j < p; j++) out[i][j] = cAdd(out[i][j], cMul(x, b[l][j]))
    }
  return out
}
export function dagger(a: Matrix): Matrix {
  return a[0].map((_, j) => a.map((row) => cConj(row[j])))
}
export function kron(a: Matrix, b: Matrix): Matrix {
  const ra = a.length, ca = a[0].length, rb = b.length, cb = b[0].length
  const out = zeros(ra * rb, ca * cb)
  for (let i = 0; i < ra; i++) for (let j = 0; j < ca; j++) for (let k = 0; k < rb; k++) for (let l = 0; l < cb; l++) out[i * rb + k][j * cb + l] = cMul(a[i][j], b[k][l])
  return out
}
export function matPow(a: Matrix, n: number): Matrix {
  let r = identity(a.length)
  for (let i = 0; i < n; i++) r = matMul(r, a)
  return r
}
export function scaleMatrix(a: Matrix, s: C): Matrix {
  return a.map((row) => row.map((x) => cMul(x, s)))
}
export function maxAbsDiff(a: Matrix, b: Matrix): number {
  let m = 0
  for (let i = 0; i < a.length; i++) for (let j = 0; j < a[0].length; j++) m = Math.max(m, Math.hypot(a[i][j].re - b[i][j].re, a[i][j].im - b[i][j].im))
  return m
}
export function approxEqual(a: Matrix, b: Matrix, tol = 1e-9): boolean {
  return a.length === b.length && a[0].length === b[0].length && maxAbsDiff(a, b) <= tol
}
/** U†U = I within tol. */
export function isUnitary(u: Matrix, tol = 1e-9): boolean {
  return u.length === u[0].length && approxEqual(matMul(dagger(u), u), identity(u.length), tol)
}

// ----------------------------------------------------------------------------- gates
export function pauliX(d: number): Matrix {
  checkDim(d)
  const m = zeros(d)
  for (let j = 0; j < d; j++) m[(j + 1) % d][j] = c(1)
  return m
}
export function pauliZ(d: number): Matrix {
  checkDim(d)
  const m = zeros(d)
  for (let j = 0; j < d; j++) m[j][j] = omega(d, j)
  return m
}
export function fourier(d: number): Matrix {
  checkDim(d)
  const s = 1 / Math.sqrt(d)
  const m = zeros(d)
  for (let k = 0; k < d; k++) for (let j = 0; j < d; j++) m[k][j] = cScale(omega(d, j * k), s)
  return m
}
/** Diagonal phase gate diag(e^{iφ_0}, …, e^{iφ_{d-1}}). */
export function phaseGate(phasesRad: number[]): Matrix {
  checkDim(phasesRad.length)
  const m = zeros(phasesRad.length)
  phasesRad.forEach((p, j) => (m[j][j] = cExpi(p)))
  return m
}
/** CSUM on (control ⊗ target), basis index = control*d + target. */
export function csum(d: number): Matrix {
  checkDim(d)
  const m = zeros(d * d)
  for (let j = 0; j < d; j++) for (let k = 0; k < d; k++) m[j * d + ((k + j) % d)][j * d + k] = c(1)
  return m
}
/** Controlled-phase (CPF / CZ) on (control ⊗ target): |j,k⟩ → ω^{jk}|j,k⟩. Symmetric in the two qudits. */
export function cz(d: number): Matrix {
  checkDim(d)
  const m = zeros(d * d)
  for (let j = 0; j < d; j++) for (let k = 0; k < d; k++) m[j * d + k][j * d + k] = omega(d, j * k)
  return m
}

/**
 * Photonic encoding label for the simulated basis. OAM: orbital-angular-momentum charges, centred so that
 * d = 4 gives ℓ = −1, 0, +1, +2 (the basis named in the 2026-02-28 source). Labels only — no optics simulated.
 */
export function oamBasis(d: number): number[] {
  checkDim(d)
  const off = Math.floor((d - 1) / 2)
  return Array.from({ length: d }, (_, k) => k - off)
}

// ----------------------------------------------------------------------------- RNG
/** Default measurement randomness: uniform [0,1) from the platform CSPRNG (Web Crypto). Measurement sampling is random by design. */
export function secureUniform(): number {
  const b = new Uint32Array(2)
  globalThis.crypto.getRandomValues(b)
  // 53 random bits
  return ((b[0] >>> 5) * 67108864 + (b[1] >>> 6)) / 9007199254740992
}
/** Deterministic PRNG (mulberry32) so measurement statistics are reproducible in tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ----------------------------------------------------------------------------- register
/**
 * n-qudit register of dimension d, dense state vector of length d^n. Qudit 0 is the most significant digit
 * (basis index = Σ digit_q · d^{n-1-q}), matching kron(q0, q1, …).
 */
export class QuditRegister {
  readonly d: number
  readonly n: number
  amps: C[]

  constructor(d: number, n: number, digits?: number[]) {
    checkDim(d)
    if (!Number.isInteger(n) || n < 1 || d ** n > 1 << 20) throw new Error(`register too large or invalid (d=${d}, n=${n})`)
    this.d = d
    this.n = n
    this.amps = Array.from({ length: d ** n }, () => c(0))
    const ds = digits ?? Array(n).fill(0)
    if (ds.length !== n || ds.some((x) => !Number.isInteger(x) || x < 0 || x >= d)) throw new Error("bad basis digits")
    this.amps[this.indexOf(ds)] = c(1)
  }

  static fromAmplitudes(d: number, n: number, amps: C[]): QuditRegister {
    const r = new QuditRegister(d, n)
    if (amps.length !== d ** n) throw new Error("amplitude length mismatch")
    r.amps = amps.map((a) => ({ ...a }))
    return r
  }

  indexOf(digits: number[]): number {
    return digits.reduce((acc, x) => acc * this.d + x, 0)
  }
  digitsOf(index: number): number[] {
    const out = Array(this.n).fill(0)
    for (let q = this.n - 1; q >= 0; q--) {
      out[q] = index % this.d
      index = Math.floor(index / this.d)
    }
    return out
  }

  norm(): number {
    return Math.sqrt(this.amps.reduce((s, a) => s + cAbs2(a), 0))
  }

  /** Apply a d×d gate to qudit q. */
  apply1(u: Matrix, q: number): this {
    const d = this.d
    if (u.length !== d || u[0].length !== d) throw new Error("single-qudit gate must be d×d")
    if (!Number.isInteger(q) || q < 0 || q >= this.n) throw new Error("bad qudit index")
    const stride = d ** (this.n - 1 - q)
    const out = this.amps.map(() => c(0))
    for (let idx = 0; idx < this.amps.length; idx++) {
      const a = this.amps[idx]
      if (a.re === 0 && a.im === 0) continue
      const j = Math.floor(idx / stride) % d
      const base = idx - j * stride
      for (let k = 0; k < d; k++) {
        const g = u[k][j]
        if (g.re === 0 && g.im === 0) continue
        out[base + k * stride] = cAdd(out[base + k * stride], cMul(g, a))
      }
    }
    this.amps = out
    return this
  }

  /** Apply a d²×d² gate to (qa ⊗ qb), qa ≠ qb, in that order (qa = control for CSUM). */
  apply2(u: Matrix, qa: number, qb: number): this {
    const d = this.d
    if (u.length !== d * d || u[0].length !== d * d) throw new Error("two-qudit gate must be d²×d²")
    if (qa === qb || [qa, qb].some((q) => !Number.isInteger(q) || q < 0 || q >= this.n)) throw new Error("bad qudit indices")
    const sa = d ** (this.n - 1 - qa), sb = d ** (this.n - 1 - qb)
    const out = this.amps.map(() => c(0))
    for (let idx = 0; idx < this.amps.length; idx++) {
      const a = this.amps[idx]
      if (a.re === 0 && a.im === 0) continue
      const ja = Math.floor(idx / sa) % d, jb = Math.floor(idx / sb) % d
      const base = idx - ja * sa - jb * sb
      const col = ja * d + jb
      for (let ka = 0; ka < d; ka++)
        for (let kb = 0; kb < d; kb++) {
          const g = u[ka * d + kb][col]
          if (g.re === 0 && g.im === 0) continue
          const t = base + ka * sa + kb * sb
          out[t] = cAdd(out[t], cMul(g, a))
        }
    }
    this.amps = out
    return this
  }

  /** Born-rule probabilities over the full basis. */
  probabilities(): number[] {
    return this.amps.map(cAbs2)
  }

  /** Marginal outcome probabilities for one qudit. */
  marginal(q: number): number[] {
    const p = Array(this.d).fill(0)
    this.amps.forEach((a, idx) => (p[this.digitsOf(idx)[q]] += cAbs2(a)))
    return p
  }

  /** Projective Z-basis measurement of qudit q; collapses and renormalises the state. */
  measure(q: number, rng: () => number = secureUniform): number {
    const p = this.marginal(q)
    const outcome = pick(p, rng())
    let s = 0
    this.amps = this.amps.map((a, idx) => {
      if (this.digitsOf(idx)[q] !== outcome) return c(0)
      s += cAbs2(a)
      return a
    })
    const k = 1 / Math.sqrt(s)
    this.amps = this.amps.map((a) => cScale(a, k))
    return outcome
  }

  /** Measure every qudit (collapses to a basis state). */
  measureAll(rng: () => number = secureUniform): number[] {
    const idx = pick(this.probabilities(), rng())
    this.amps = this.amps.map((_, i) => c(i === idx ? 1 : 0))
    return this.digitsOf(idx)
  }

  /** Sample `shots` full-register outcomes from the current state WITHOUT collapsing it. Returns counts by basis index. */
  sample(shots: number, rng: () => number = secureUniform): number[] {
    const p = this.probabilities()
    const counts = Array(p.length).fill(0)
    for (let s = 0; s < shots; s++) counts[pick(p, rng())]++
    return counts
  }
}

function pick(p: number[], u: number): number {
  const total = p.reduce((a, b) => a + b, 0)
  let acc = 0
  const x = u * total
  for (let i = 0; i < p.length; i++) {
    acc += p[i]
    if (x < acc) return i
  }
  // floating-point tail: last index with non-zero probability
  for (let i = p.length - 1; i >= 0; i--) if (p[i] > 0) return i
  return p.length - 1
}

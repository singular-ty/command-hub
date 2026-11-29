// @ts-nocheck — plain ESM (also run by node scripts); covered by vitest
/**
 * Companion AI — BM25 lexical retrieval over corpus chunks (real scoring, no embeddings needed).
 * k1=1.2, b=0.75. Title terms are counted twice.
 */
const STOP = new Set(
  "a an the and or but if then so of to in on at by for with from into as is are was were be been being am do does did have has had i me my we our you your he she it its they them their this that these those there here what which who whom when where why how can could should would will shall may might must not no yes just also very too than about over under up down out off more most some any all each every both few other such only own same".split(" "),
)

export function tokenize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9&.\-_ ]+/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^[.\-_]+|[.\-_]+$/g, ""))
    .filter((t) => t.length > 1 && !STOP.has(t))
}

/**
 * @param {Array<{ id: string, title?: string, text: string, source?: string, pack?: string }>} docs
 */
export function buildIndex(docs, k1 = 1.2, b = 0.75) {
  /** @type {Map<string, number>} */
  const df = new Map()
  const tfs = []
  let totalLen = 0
  for (const d of docs) {
    const toks = [...tokenize(d.title ?? ""), ...tokenize(d.title ?? ""), ...tokenize(d.text)]
    /** @type {Map<string, number>} */
    const tf = new Map()
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1)
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1)
    tfs.push({ tf, len: toks.length })
    totalLen += toks.length
  }
  const N = docs.length
  const avg = N ? totalLen / N : 0
  return {
    size: N,
    /** @param {string} q @param {number} [k] @param {{ packs?: string[] }} [opts] */
    search(q, k = 6, opts = {}) {
      const qt = [...new Set(tokenize(q))]
      if (!qt.length || !N) return []
      const scores = []
      for (let i = 0; i < N; i++) {
        if (opts.packs && opts.packs.length && !opts.packs.includes(docs[i].pack ?? "")) continue
        const { tf, len } = tfs[i]
        let s = 0
        for (const t of qt) {
          const f = tf.get(t)
          if (!f) continue
          const n = df.get(t) ?? 0
          const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5))
          s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * len) / (avg || 1))))
        }
        if (s > 0) scores.push({ i, s })
      }
      scores.sort((x, y) => y.s - x.s)
      return scores.slice(0, k).map(({ i, s }) => ({ ...docs[i], score: Math.round(s * 1000) / 1000 }))
    },
  }
}

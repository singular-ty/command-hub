"use client"

/** Animated presence orb. State comes from real signals: offline = health check failed, thinking = waiting on the
 *  first token, speaking = tokens arriving. CSS transforms/opacity only; honours prefers-reduced-motion. */
export type OrbState = "idle" | "thinking" | "speaking" | "offline"

export function Orb({ state, size = 38 }: { state: OrbState; size?: number }) {
  return (
    <span className="cai-orb" data-state={state} style={{ ["--orb" as string]: `${size}px` }} role="img" aria-label={`companion ${state}`}>
      <i className="ring" />
      <i className="ring r2" />
      <i className="core" />
      <i className="glyph" />
    </span>
  )
}

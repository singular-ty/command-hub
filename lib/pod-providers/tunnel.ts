/**
 * Tunnel-only policy for remote pods.
 * Only 22/tcp may be exposed. Ollama in the pod listens on 127.0.0.1:11434 and is reached from the
 * hub with `ssh -L 127.0.0.1:11435:127.0.0.1:11434 …`; then RUNPOD_OLLAMA_URL=http://127.0.0.1:11435
 * plugs it into the overflow ladder's tunnel rung. A public :11434 is never opened.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export class TunnelPolicyError extends Error {}

export function assertTunnelOnly(ports: Array<string | number>): void {
  for (const p of ports) {
    const s = String(p).trim().toLowerCase()
    if (s !== "22/tcp" && s !== "22") throw new TunnelPolicyError(`tunnel-only: refusing to expose port ${s} (only 22/tcp is allowed)`)
  }
}

/** Container start command: install Ollama, bind loopback only, then hand off to the image's SSH start script. */
export function ollamaBootstrap(startScript: string | null): string {
  const tail = startScript ? ` && exec ${startScript}` : " && exec sleep infinity"
  return `bash -lc "(command -v ollama >/dev/null || curl -fsSL https://ollama.com/install.sh | sh) && (OLLAMA_HOST=127.0.0.1:11434 nohup ollama serve >/var/log/ollama.log 2>&1 &)${tail}"`
}

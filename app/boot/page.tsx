"use client"

/**
 * AURORA BLACK boot / login.
 *  - With ?invite=<signed operator invite>: first-run enrollment → username + complex password →
 *    RFC 6238 TOTP enrollment (QR) → confirm code → session.
 *  - Otherwise: username + password + TOTP login.
 * Real auth: Argon2id hashes, hub-signed session cookie, server-side lockout. No demo bypass.
 */
import { Suspense, useEffect, useMemo, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { GlitchText } from "@/components/aurora/glitch-text"
import { TerminalText } from "@/components/aurora/terminal-text"
import { ClassificationHeader } from "@/components/aurora/classification-header"
import { ScanlineOverlay } from "@/components/aurora/scanline-overlay"
import { TimestampFooter } from "@/components/aurora/timestamp-footer"

type SessionInfo = {
  authenticated: boolean
  username: string | null
  operatorsEnrolled: boolean
  secureMode: boolean
  openLab: boolean
  bootGate: boolean
}

const field =
  "w-full bg-black border border-white/30 px-3 py-2 font-mono text-sm text-white focus:border-white focus:outline-none rounded-none"
const btn =
  "border border-white px-6 py-2 font-mono text-xs tracking-widest text-white hover:bg-white hover:text-black disabled:opacity-30 rounded-none"

function safeNext(n: string | null): string {
  if (!n || !n.startsWith("/") || n.startsWith("//") || n.startsWith("/boot")) return "/"
  return n
}

function BootInner() {
  const router = useRouter()
  const params = useSearchParams()
  const invite = params.get("invite") || ""
  const next = safeNext(params.get("next"))

  const [info, setInfo] = useState<SessionInfo | null>(null)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [password2, setPassword2] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [problems, setProblems] = useState<string[]>([])
  const [enroll, setEnroll] = useState<{ qr: string; secret: string; enrollToken: string; username: string } | null>(null)

  useEffect(() => {
    fetch("/api/aurora/auth/session", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setInfo(d))
      .catch(() => setInfo(null))
  }, [])

  const mode = useMemo(() => (invite ? (enroll ? "confirm" : "enroll") : "login"), [invite, enroll])

  async function post(url: string, body: unknown) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify(body),
    })
    return { res, data: await res.json().catch(() => ({})) }
  }

  async function doEnroll() {
    setError("")
    setProblems([])
    if (password !== password2) {
      setError("PASSWORDS DO NOT MATCH")
      return
    }
    setBusy(true)
    try {
      const { data } = await post("/api/aurora/auth/enroll", { invite, username, password })
      if (!data.ok) {
        setError(String(data.error || "enroll_failed").toUpperCase() + (data.reason ? ` // ${String(data.reason).toUpperCase()}` : ""))
        setProblems(Array.isArray(data.problems) ? data.problems : [])
        return
      }
      setEnroll({ qr: data.qr, secret: data.secret, enrollToken: data.enrollToken, username: data.username })
      setPassword("")
      setPassword2("")
    } finally {
      setBusy(false)
    }
  }

  async function doConfirm() {
    if (!enroll) return
    setError("")
    setBusy(true)
    try {
      const { data } = await post("/api/aurora/auth/enroll/confirm", { enrollToken: enroll.enrollToken, code })
      if (!data.ok) {
        setError(String(data.error || "confirm_failed").toUpperCase())
        return
      }
      router.replace(next)
    } finally {
      setBusy(false)
    }
  }

  async function doLogin() {
    setError("")
    setBusy(true)
    try {
      const { res, data } = await post("/api/aurora/auth/login", { username, password, code })
      if (!data.ok) {
        setError(res.status === 423 ? "ACCOUNT LOCKED // TRY AGAIN LATER" : res.status === 429 ? "RATE LIMITED" : "ACCESS DENIED")
        return
      }
      router.replace(next)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-black flex flex-col">
      <ScanlineOverlay intensity="light" />
      <ClassificationHeader level="SECRET" />
      <div className="flex-1 flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md space-y-8">
          <div className="text-center space-y-3">
            <GlitchText text="AURORA BLACK" className="text-3xl tracking-[0.35em] text-white" intensity="low" />
            <div className="h-px w-48 mx-auto bg-white/20" />
            <TerminalText
              text={mode === "login" ? "OPERATOR AUTHENTICATION" : mode === "enroll" ? "FIRST-RUN ENROLLMENT" : "BIND AUTHENTICATOR"}
              className="text-xs tracking-[0.3em] text-white/50"
              speed={30}
            />
          </div>

          {info?.authenticated && mode === "login" ? (
            <div className="border border-white/30 p-4 space-y-3 text-center">
              <p className="text-xs tracking-widest text-white/60">SESSION ACTIVE // {info.username?.toUpperCase()}</p>
              <div className="flex justify-center gap-3">
                <button className={btn} onClick={() => router.replace(next)}>ENTER HUB</button>
                <button
                  className={btn}
                  onClick={async () => {
                    await post("/api/aurora/auth/logout", {})
                    location.reload()
                  }}
                >
                  SIGN OUT
                </button>
              </div>
            </div>
          ) : null}

          {mode === "login" && !info?.authenticated ? (
            <form
              className="border border-white/30 p-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                void doLogin()
              }}
            >
              {info && !info.operatorsEnrolled ? (
                <div className="border border-white/20 p-3 text-xs text-white/60 space-y-2">
                  <p className="tracking-widest">NO OPERATOR ENROLLED</p>
                  <p>On the hub host, mint a first-run operator invite and open the printed link:</p>
                  <pre className="whitespace-pre-wrap text-white/80">node scripts/aurora/invite.mjs create --purpose operator --role owner --label owner</pre>
                </div>
              ) : null}
              <label className="block space-y-1">
                <span className="text-[10px] tracking-[0.3em] text-white/40">USERNAME</span>
                <input className={field} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] tracking-[0.3em] text-white/40">PASSWORD</span>
                <input className={field} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] tracking-[0.3em] text-white/40">TOTP CODE</span>
                <input className={field} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoComplete="one-time-code" />
              </label>
              <button className={btn} disabled={busy || !username || !password || code.length !== 6} type="submit">
                {busy ? "VERIFYING..." : "AUTHENTICATE"}
              </button>
            </form>
          ) : null}

          {mode === "enroll" ? (
            <form
              className="border border-white/30 p-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                void doEnroll()
              }}
            >
              <p className="text-xs text-white/50">Invite detected. Create your operator login. The invite is consumed only after these fields pass validation.</p>
              <label className="block space-y-1">
                <span className="text-[10px] tracking-[0.3em] text-white/40">USERNAME (a-z 0-9 . _ -)</span>
                <input className={field} value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} autoComplete="username" />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] tracking-[0.3em] text-white/40">PASSWORD (14+ CHARS, UPPER, LOWER, DIGIT, SYMBOL)</span>
                <input className={field} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] tracking-[0.3em] text-white/40">CONFIRM PASSWORD</span>
                <input className={field} type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" />
              </label>
              <button className={btn} disabled={busy || !username || !password} type="submit">
                {busy ? "HASHING..." : "CREATE LOGIN"}
              </button>
            </form>
          ) : null}

          {mode === "confirm" && enroll ? (
            <form
              className="border border-white/30 p-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                void doConfirm()
              }}
            >
              <p className="text-xs text-white/50">
                Scan with an authenticator app (RFC 6238 TOTP). The secret is shown once and stored only sealed on the hub.
              </p>
              <div className="flex justify-center bg-white p-2 w-fit mx-auto">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={enroll.qr} alt="TOTP enrollment QR code" width={240} height={240} />
              </div>
              <p className="text-[10px] tracking-widest text-white/40 break-all text-center">MANUAL KEY: {enroll.secret}</p>
              <label className="block space-y-1">
                <span className="text-[10px] tracking-[0.3em] text-white/40">6-DIGIT CODE</span>
                <input className={field} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoComplete="one-time-code" />
              </label>
              <button className={btn} disabled={busy || code.length !== 6} type="submit">
                {busy ? "VERIFYING..." : "BIND + ENTER"}
              </button>
            </form>
          ) : null}

          {error ? <p className="text-xs tracking-widest text-white text-center">{error}</p> : null}
          {problems.length ? (
            <ul className="text-xs text-white/60 list-disc pl-6">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}

          {info ? (
            <p className="text-center text-[10px] tracking-[0.25em] text-white/30">
              SECURE_MODE {info.secureMode ? "ON" : "OFF"} // OPEN LAB {info.openLab ? "ON" : "OFF"}
            </p>
          ) : null}
        </div>
      </div>
      <TimestampFooter />
    </main>
  )
}

export default function BootPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-black" />}>
      <BootInner />
    </Suspense>
  )
}

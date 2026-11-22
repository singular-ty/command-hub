//! Command Hub native console tier — confined backend.
//!
//! Copyright 2026 Singular/ty Defense Solutions, LLC (Christian Wilford / s3v3n)
//! SPDX-License-Identifier: Apache-2.0
//!
//! This crate is the only code path from the UI bridge to process execution.
//! It deliberately has no GUI dependencies so the security-critical logic can
//! be built and tested headless.
//!
//! Flow: [`BridgeRequest`] (deserialised from the webview, untrusted) ->
//! [`handle`] validates it against a closed allow-list -> [`SandboxSpec`] ->
//! [`bwrap_argv`] builds an explicit bubblewrap argv (no shell string is ever
//! interpreted on the host) -> [`run`] executes with a timeout and output cap.

use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Max bytes of script text accepted from the UI in one request.
pub const MAX_SCRIPT_BYTES: usize = 64 * 1024;
/// Max bytes captured per stream (stdout / stderr); the rest is discarded.
pub const MAX_OUTPUT_BYTES: usize = 256 * 1024;
/// Hard wall-clock limit for one exec.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(120);
/// tmpfs size for ephemeral (RAM-only) workdirs.
pub const EPHEMERAL_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BrokerError {
    InvalidSession(String),
    ScriptTooLarge(usize),
    EmptyScript,
    InterpreterMissing(&'static str),
    BwrapMissing,
    Io(String),
}

impl std::fmt::Display for BrokerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            BrokerError::InvalidSession(s) => write!(f, "invalid session id: {s:?}"),
            BrokerError::ScriptTooLarge(n) => write!(f, "script too large: {n} bytes (max {MAX_SCRIPT_BYTES})"),
            BrokerError::EmptyScript => write!(f, "empty script"),
            BrokerError::InterpreterMissing(p) => write!(f, "interpreter not installed on host: {p}"),
            BrokerError::BwrapMissing => write!(f, "bubblewrap (bwrap) not found; sandbox unavailable"),
            BrokerError::Io(e) => write!(f, "io error: {e}"),
        }
    }
}
impl std::error::Error for BrokerError {}

/// Closed set of interpreters the console may start. Anything else is
/// unrepresentable, so the UI cannot name an arbitrary host binary.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Profile {
    Bash,
    Sh,
    Zsh,
    Python,
}

impl Profile {
    pub fn interpreter(self) -> &'static str {
        match self {
            Profile::Bash => "/usr/bin/bash",
            Profile::Sh => "/usr/bin/sh",
            Profile::Zsh => "/usr/bin/zsh",
            Profile::Python => "/usr/bin/python3",
        }
    }
    fn argv(self, script: &str) -> Vec<String> {
        vec![self.interpreter().to_string(), "-c".to_string(), script.to_string()]
    }
}

/// Session ids name the per-session workdir, so they are strictly validated:
/// 1-64 chars of `[a-z0-9-]`, not starting with `-`. No path separators, no
/// `..`, no NUL — nothing that could escape the workdir base.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionId(String);

impl SessionId {
    pub fn parse(s: &str) -> Result<Self, BrokerError> {
        let ok = !s.is_empty()
            && s.len() <= 64
            && !s.starts_with('-')
            && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if ok { Ok(SessionId(s.to_string())) } else { Err(BrokerError::InvalidSession(s.to_string())) }
    }
    pub fn as_str(&self) -> &str { &self.0 }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Workdir {
    /// Host directory (already resolved and created) bind-mounted RW at /work.
    Host(PathBuf),
    /// RAM-backed tmpfs at /work; nothing touches disk.
    Ephemeral,
}

#[derive(Debug, Clone)]
pub struct SandboxSpec {
    pub workdir: Workdir,
    pub network: bool,
    pub argv: Vec<String>,
}

/// Requests the UI may send over the bridge. This enum IS the allow-list.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum BridgeRequest {
    /// Report what this host can actually do (measured, not assumed).
    Capabilities,
    /// Run a script with an allow-listed interpreter inside the sandbox.
    Exec {
        session: String,
        profile: Profile,
        script: String,
        #[serde(default)]
        network: bool,
        #[serde(default)]
        ephemeral: bool,
    },
}

#[derive(Debug, Clone, Serialize)]
pub struct ExecOutput {
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub stdout_truncated: bool,
    pub stderr_truncated: bool,
    pub timed_out: bool,
    pub elapsed_ms: u128,
    pub sandbox: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct Capabilities {
    /// `bwrap --version` output if present.
    pub bwrap: Option<String>,
    /// True only if a real `bwrap --unshare-user` sandbox started and exited 0.
    pub rootless_sandbox: bool,
    pub interpreters: Vec<(Profile, bool)>,
    /// "PASS" only when a live kvm-probe result exists for this kernel+host.
    pub kvm: String,
    pub vm_tier_enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "result", rename_all = "snake_case")]
pub enum BridgeResponse {
    Capabilities(Capabilities),
    Exec(ExecOutput),
    Error { message: String },
}

/// Locates bwrap. Only fixed system paths are considered (never $PATH from
/// the webview's environment).
pub fn find_bwrap() -> Option<PathBuf> {
    ["/usr/bin/bwrap", "/usr/local/bin/bwrap"].iter().map(PathBuf::from).find(|p| p.is_file())
}

/// Builds the bubblewrap argv. Mirrors scripts/native/console-sandbox.sh.
pub fn bwrap_argv(spec: &SandboxSpec, etc_dir: &Path) -> Vec<OsString> {
    let mut a: Vec<OsString> = Vec::new();
    let mut push = |xs: &[&str]| a.extend(xs.iter().map(OsString::from));
    push(&["--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup-try"]);
    if spec.network { push(&["--share-net"]); } else { push(&["--unshare-net"]); }
    push(&["--uid", "1000", "--gid", "1000", "--hostname", "sandbox",
        "--disable-userns", "--cap-drop", "ALL", "--die-with-parent", "--new-session",
        "--clearenv",
        "--setenv", "HOME", "/work", "--setenv", "USER", "operator", "--setenv", "LOGNAME", "operator",
        "--setenv", "PATH", "/usr/local/bin:/usr/bin:/bin", "--setenv", "LANG", "C.UTF-8",
        "--setenv", "PIP_DISABLE_PIP_VERSION_CHECK", "1", "--setenv", "COMMAND_HUB_SANDBOX", "bwrap",
        "--ro-bind", "/usr", "/usr",
        "--symlink", "usr/bin", "/bin", "--symlink", "usr/sbin", "/sbin",
        "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64"]);
    let mut ro = vec!["/etc/ssl", "/etc/ca-certificates", "/etc/alternatives", "/etc/ld.so.cache", "/etc/localtime", "/etc/zsh"];
    if spec.network { ro.push("/etc/resolv.conf"); }
    for p in ro {
        if Path::new(p).exists() { a.extend([OsString::from("--ro-bind"), p.into(), p.into()]); }
    }
    for f in ["passwd", "group", "hostname"] {
        a.extend([OsString::from("--ro-bind"), etc_dir.join(f).into_os_string(), format!("/etc/{f}").into()]);
    }
    a.extend(["--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--tmpfs", "/run"].map(OsString::from));
    match &spec.workdir {
        Workdir::Host(p) => a.extend([OsString::from("--bind"), p.clone().into_os_string(), "/work".into()]),
        Workdir::Ephemeral => a.extend(["--size".into(), EPHEMERAL_BYTES.to_string().into(), "--tmpfs".into(), OsString::from("/work")]),
    }
    a.extend(["--chdir", "/work", "--"].map(OsString::from));
    a.extend(spec.argv.iter().map(OsString::from));
    a
}

fn write_synthetic_etc(dir: &Path) -> std::io::Result<()> {
    std::fs::write(dir.join("passwd"), "operator:x:1000:1000:sandbox operator:/work:/usr/bin/bash\nnobody:x:65534:65534:nobody:/nonexistent:/usr/sbin/nologin\n")?;
    std::fs::write(dir.join("group"), "operator:x:1000:\nnogroup:x:65534:\n")?;
    std::fs::write(dir.join("hostname"), "sandbox\n")
}

fn read_capped<R: Read + Send + 'static>(mut r: R) -> std::thread::JoinHandle<(Vec<u8>, bool)> {
    std::thread::spawn(move || {
        let mut out = Vec::new();
        let mut buf = [0u8; 8192];
        let mut truncated = false;
        loop {
            match r.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let room = MAX_OUTPUT_BYTES.saturating_sub(out.len());
                    if n > room { truncated = true; }
                    out.extend_from_slice(&buf[..n.min(room)]);
                }
            }
        }
        (out, truncated)
    })
}

/// Runs `spec` inside bubblewrap with a wall-clock timeout and output caps.
pub fn run(spec: &SandboxSpec, timeout: Duration) -> Result<ExecOutput, BrokerError> {
    let bwrap = find_bwrap().ok_or(BrokerError::BwrapMissing)?;
    let etc = std::env::temp_dir().join(format!("chub-etc-{}-{}", std::process::id(), unique()));
    std::fs::create_dir(&etc).map_err(|e| BrokerError::Io(e.to_string()))?;
    let _guard = RemoveOnDrop(etc.clone());
    write_synthetic_etc(&etc).map_err(|e| BrokerError::Io(e.to_string()))?;

    let start = Instant::now();
    let mut child = Command::new(bwrap)
        .args(bwrap_argv(spec, &etc))
        .env_clear()
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| BrokerError::Io(e.to_string()))?;
    let out_h = read_capped(child.stdout.take().expect("piped"));
    let err_h = read_capped(child.stderr.take().expect("piped"));
    let mut timed_out = false;
    let status = loop {
        match child.try_wait().map_err(|e| BrokerError::Io(e.to_string()))? {
            Some(s) => break Some(s),
            None if start.elapsed() >= timeout => {
                timed_out = true;
                let _ = child.kill(); // bwrap --die-with-parent semantics also reap the tree
                break child.wait().ok();
            }
            None => std::thread::sleep(Duration::from_millis(20)),
        }
    };
    let (so, st) = out_h.join().unwrap_or_default();
    let (se, et) = err_h.join().unwrap_or_default();
    Ok(ExecOutput {
        exit_code: status.and_then(|s| s.code()),
        stdout: String::from_utf8_lossy(&so).into_owned(),
        stderr: String::from_utf8_lossy(&se).into_owned(),
        stdout_truncated: st,
        stderr_truncated: et,
        timed_out,
        elapsed_ms: start.elapsed().as_millis(),
        sandbox: "bubblewrap (rootless user namespace)",
    })
}

fn unique() -> u128 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0)
}

struct RemoveOnDrop(PathBuf);
impl Drop for RemoveOnDrop {
    fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); }
}

/// Measured capabilities. Starts a real throwaway sandbox to prove rootless
/// namespaces work; reads the kvm-probe state file for the VM tier gate.
pub fn capabilities(kvm_state_file: &Path) -> Capabilities {
    let bwrap = find_bwrap().and_then(|b| Command::new(b).arg("--version").output().ok())
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
    let rootless_sandbox = bwrap.is_some()
        && run(&SandboxSpec { workdir: Workdir::Ephemeral, network: false, argv: vec!["/usr/bin/true".into()] }, Duration::from_secs(10))
            .map(|o| o.exit_code == Some(0)).unwrap_or(false);
    let interpreters = [Profile::Bash, Profile::Sh, Profile::Zsh, Profile::Python]
        .into_iter().map(|p| (p, Path::new(p.interpreter()).is_file())).collect();
    let kvm = kvm_gate(kvm_state_file);
    let vm_tier_enabled = kvm == "PASS";
    Capabilities { bwrap, rootless_sandbox, interpreters, kvm, vm_tier_enabled }
}

/// Fail-closed VM gate: PASS only if a live probe recorded PASS for the
/// current kernel release and hostname. Missing/corrupt/stale => not PASS.
pub fn kvm_gate(state_file: &Path) -> String {
    let Ok(text) = std::fs::read_to_string(state_file) else { return "UNVERIFIED (no live probe result)".into() };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else { return "UNVERIFIED (corrupt probe state)".into() };
    let kernel = Command::new("uname").arg("-r").output().ok().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
    let host = std::fs::read_to_string("/proc/sys/kernel/hostname").ok().map(|s| s.trim().to_string());
    let verdict = v.get("verdict").and_then(|x| x.as_str()).unwrap_or("UNKNOWN");
    let live = v.get("live").and_then(|x| x.as_bool()).unwrap_or(false);
    let same_kernel = v.get("kernel").and_then(|x| x.as_str()).map(String::from) == kernel;
    let same_host = v.get("host").and_then(|x| x.as_str()).map(String::from) == host;
    match (verdict, live, same_kernel && same_host) {
        ("PASS", true, true) => "PASS".into(),
        ("PASS", _, false) => "UNVERIFIED (probe result is for a different kernel/host)".into(),
        (v, _, _) => format!("{v} (VM tier disabled)"),
    }
}

/// Configuration the native shell passes in (resolved app data dirs).
#[derive(Debug, Clone)]
pub struct BrokerConfig {
    /// Parent directory for per-session workdirs, e.g. ~/.local/share/command-hub/console
    pub workdir_base: PathBuf,
    pub kvm_state_file: PathBuf,
    pub timeout: Duration,
}

/// Single entry point for the UI bridge. Validates, then dispatches.
pub fn handle(cfg: &BrokerConfig, req: BridgeRequest) -> BridgeResponse {
    match req {
        BridgeRequest::Capabilities => BridgeResponse::Capabilities(capabilities(&cfg.kvm_state_file)),
        BridgeRequest::Exec { session, profile, script, network, ephemeral } => {
            match exec(cfg, &session, profile, &script, network, ephemeral) {
                Ok(o) => BridgeResponse::Exec(o),
                Err(e) => BridgeResponse::Error { message: e.to_string() },
            }
        }
    }
}

fn exec(cfg: &BrokerConfig, session: &str, profile: Profile, script: &str, network: bool, ephemeral: bool) -> Result<ExecOutput, BrokerError> {
    let sid = SessionId::parse(session)?;
    if script.is_empty() { return Err(BrokerError::EmptyScript); }
    if script.len() > MAX_SCRIPT_BYTES { return Err(BrokerError::ScriptTooLarge(script.len())); }
    if !Path::new(profile.interpreter()).is_file() { return Err(BrokerError::InterpreterMissing(profile.interpreter())); }
    let workdir = if ephemeral {
        Workdir::Ephemeral
    } else {
        let dir = cfg.workdir_base.join(sid.as_str());
        std::fs::create_dir_all(&dir).map_err(|e| BrokerError::Io(e.to_string()))?;
        let dir = dir.canonicalize().map_err(|e| BrokerError::Io(e.to_string()))?;
        let base = cfg.workdir_base.canonicalize().map_err(|e| BrokerError::Io(e.to_string()))?;
        // Defence in depth against symlink tricks in the base directory.
        if !dir.starts_with(&base) || dir == base { return Err(BrokerError::InvalidSession(session.into())); }
        Workdir::Host(dir)
    };
    run(&SandboxSpec { workdir, network, argv: profile.argv(script) }, cfg.timeout)
}

/// Shared handle type for embedding in the Tauri app state.
pub type SharedConfig = Arc<Mutex<BrokerConfig>>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_ids_are_strict() {
        for ok in ["a", "s1", "abc-123", &"x".repeat(64)] { assert!(SessionId::parse(ok).is_ok(), "{ok}"); }
        for bad in ["", "-a", "../x", "a/b", "A", "a b", "a\0", "a.b", "..", &"x".repeat(65)] {
            assert!(SessionId::parse(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn unknown_ops_and_fields_are_rejected() {
        assert!(serde_json::from_str::<BridgeRequest>(r#"{"op":"spawn","cmd":"/bin/sh"}"#).is_err());
        assert!(serde_json::from_str::<BridgeRequest>(r#"{"op":"exec","session":"s","profile":"perl","script":"x"}"#).is_err());
        assert!(serde_json::from_str::<BridgeRequest>(r#"{"op":"exec","session":"s","profile":"bash","script":"x","host":true}"#).is_err());
        assert!(serde_json::from_str::<BridgeRequest>(r#"{"op":"capabilities"}"#).is_ok());
    }

    #[test]
    fn argv_has_isolation_flags_and_no_network_by_default() {
        let spec = SandboxSpec { workdir: Workdir::Ephemeral, network: false, argv: vec!["/usr/bin/true".into()] };
        let a: Vec<String> = bwrap_argv(&spec, Path::new("/tmp/e")).into_iter().map(|s| s.into_string().unwrap()).collect();
        for f in ["--unshare-user", "--unshare-pid", "--unshare-net", "--disable-userns", "--die-with-parent", "--new-session", "--clearenv"] {
            assert!(a.iter().any(|x| x == f), "missing {f}");
        }
        assert!(a.windows(2).any(|w| w[0] == "--cap-drop" && w[1] == "ALL"));
        assert!(!a.iter().any(|x| x == "--share-net"));
        assert!(!a.iter().any(|x| x == "/home" || x == "/root"), "host home must never be mounted");
        // the command comes after the "--" terminator
        let dd = a.iter().position(|x| x == "--").unwrap();
        assert_eq!(&a[dd + 1..], ["/usr/bin/true"]);
    }

    #[test]
    fn network_is_explicit_opt_in() {
        let spec = SandboxSpec { workdir: Workdir::Ephemeral, network: true, argv: vec!["/usr/bin/true".into()] };
        let a: Vec<String> = bwrap_argv(&spec, Path::new("/tmp/e")).into_iter().map(|s| s.into_string().unwrap()).collect();
        assert!(a.iter().any(|x| x == "--share-net"));
        assert!(!a.iter().any(|x| x == "--unshare-net"));
    }

    #[test]
    fn oversized_and_empty_scripts_rejected() {
        let cfg = BrokerConfig { workdir_base: std::env::temp_dir(), kvm_state_file: "/nonexistent".into(), timeout: DEFAULT_TIMEOUT };
        let big = "x".repeat(MAX_SCRIPT_BYTES + 1);
        assert!(matches!(exec(&cfg, "s", Profile::Bash, &big, false, true), Err(BrokerError::ScriptTooLarge(_))));
        assert!(matches!(exec(&cfg, "s", Profile::Bash, "", false, true), Err(BrokerError::EmptyScript)));
        assert!(matches!(exec(&cfg, "../etc", Profile::Bash, "id", false, false), Err(BrokerError::InvalidSession(_))));
    }

    #[test]
    fn kvm_gate_fails_closed() {
        let d = std::env::temp_dir().join(format!("chub-kvm-{}", unique()));
        std::fs::create_dir_all(&d).unwrap();
        assert!(kvm_gate(&d.join("missing.json")).starts_with("UNVERIFIED"));
        std::fs::write(d.join("bad.json"), "{not json").unwrap();
        assert!(kvm_gate(&d.join("bad.json")).starts_with("UNVERIFIED"));
        std::fs::write(d.join("fail.json"), r#"{"verdict":"FAIL","live":true,"kernel":"x","host":"y"}"#).unwrap();
        assert!(kvm_gate(&d.join("fail.json")).starts_with("FAIL"));
        std::fs::write(d.join("other.json"), r#"{"verdict":"PASS","live":true,"kernel":"some-other-kernel","host":"other"}"#).unwrap();
        assert!(kvm_gate(&d.join("other.json")).starts_with("UNVERIFIED"));
        std::fs::remove_dir_all(&d).ok();
    }
}

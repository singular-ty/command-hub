//! Live tests: these spawn a REAL bubblewrap sandbox. They are skipped (with a
//! printed reason) only if bwrap is not installed on the host.
use console_broker::*;
use std::time::Duration;

fn cfg(base: &std::path::Path) -> BrokerConfig {
    BrokerConfig { workdir_base: base.to_path_buf(), kvm_state_file: "/nonexistent/kvm-probe.json".into(), timeout: Duration::from_secs(60) }
}

fn exec_ok(c: &BrokerConfig, profile: Profile, script: &str) -> ExecOutput {
    let req = BridgeRequest::Exec { session: "live-test".into(), profile, script: script.into(), network: false, ephemeral: false };
    match handle(c, req) {
        BridgeResponse::Exec(o) => o,
        other => panic!("unexpected response: {other:?}"),
    }
}

fn base(name: &str) -> Option<std::path::PathBuf> {
    if find_bwrap().is_none() { eprintln!("SKIP: bwrap not installed"); return None; }
    let d = std::env::temp_dir().join(format!("chub-broker-live-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    Some(d)
}

#[test]
fn sandbox_identity_and_isolation() {
    let Some(b) = base("ident") else { return };
    let host_home = std::env::var("HOME").unwrap_or_else(|_| "/home".into());
    let o = exec_ok(&cfg(&b), Profile::Bash, &format!(
        "id -u; cat /etc/hostname; grep CapEff /proc/self/status; test -e '{host_home}' && echo HOME_VISIBLE; test -e /home && echo SLASH_HOME; touch /usr/x 2>/dev/null && echo USR_WRITABLE; unshare -U true 2>/dev/null && echo NESTED_USERNS; echo done"));
    assert_eq!(o.exit_code, Some(0), "stderr: {}", o.stderr);
    assert!(o.stdout.contains("1000\nsandbox\n"), "{}", o.stdout);
    assert!(o.stdout.contains("CapEff:\t0000000000000000"), "{}", o.stdout);
    for leak in ["HOME_VISIBLE", "SLASH_HOME", "USR_WRITABLE", "NESTED_USERNS"] { assert!(!o.stdout.contains(leak), "{leak}: {}", o.stdout); }
    assert!(o.stdout.ends_with("done\n"));
    std::fs::remove_dir_all(&b).ok();
}

#[test]
fn python_venv_and_pip_work_inside_sandbox() {
    let Some(b) = base("venv") else { return };
    let c = cfg(&b);
    let o = exec_ok(&c, Profile::Python, "import subprocess,sys; subprocess.run([sys.executable,'-m','venv','venv'],check=True); print(subprocess.run(['venv/bin/pip','--version'],capture_output=True,text=True,check=True).stdout)");
    assert_eq!(o.exit_code, Some(0), "stderr: {}", o.stderr);
    assert!(o.stdout.starts_with("pip ") && o.stdout.contains("/work/venv/"), "{}", o.stdout);
    // The venv persisted in the session workdir on the host side.
    assert!(b.join("live-test/venv/bin/python").exists());
    std::fs::remove_dir_all(&b).ok();
}

#[test]
fn no_network_by_default() {
    let Some(b) = base("net") else { return };
    let o = exec_ok(&cfg(&b), Profile::Python, "import socket\ntry:\n socket.create_connection(('1.1.1.1',443),timeout=3); print('NET_UP')\nexcept OSError as e: print('NET_DOWN', e.errno)");
    assert!(o.stdout.starts_with("NET_DOWN"), "{}", o.stdout);
    std::fs::remove_dir_all(&b).ok();
}

#[test]
fn timeout_kills_runaway() {
    let Some(b) = base("timeout") else { return };
    let mut c = cfg(&b);
    c.timeout = Duration::from_secs(2);
    let o = exec_ok(&c, Profile::Bash, "sleep 30");
    assert!(o.timed_out);
    assert!(o.elapsed_ms < 10_000);
    std::fs::remove_dir_all(&b).ok();
}

#[test]
fn capabilities_are_measured() {
    if find_bwrap().is_none() { eprintln!("SKIP: bwrap not installed"); return; }
    let caps = capabilities(std::path::Path::new("/nonexistent/kvm-probe.json"));
    assert!(caps.rootless_sandbox, "{caps:?}");
    assert!(!caps.vm_tier_enabled, "VM tier must be off without a live PASS");
}

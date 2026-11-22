// Command Hub — native desktop shell.
// Copyright 2026 Singular/ty Defense Solutions, LLC (Christian Wilford / s3v3n)
// SPDX-License-Identifier: Apache-2.0
//
// Loads the EXISTING Command Hub Next.js UI (same GUI/UX) from a loopback-only
// URL and exposes exactly one IPC command, `console_bridge`, which forwards a
// validated request to the console-broker crate (rootless bubblewrap sandbox).
// See docs/native/ARCHITECTURE.md and docs/native/SECURITY_MODEL.md.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use console_broker::{BridgeRequest, BridgeResponse, BrokerConfig, DEFAULT_TIMEOUT};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

const DEFAULT_HUB_URL: &str = "http://127.0.0.1:3000/";

/// The hub URL may only point at this machine. A remote origin would hand the
/// IPC bridge to whoever controls that server, so it is refused outright.
fn hub_url() -> Result<url::Url, String> {
    let raw = std::env::var("COMMAND_HUB_URL").unwrap_or_else(|_| DEFAULT_HUB_URL.to_string());
    let u = url::Url::parse(&raw).map_err(|e| format!("COMMAND_HUB_URL invalid: {e}"))?;
    let loopback = matches!(u.host_str(), Some("127.0.0.1") | Some("localhost") | Some("[::1]"));
    if u.scheme() != "http" && u.scheme() != "https" || !loopback {
        return Err(format!("COMMAND_HUB_URL must be a loopback http(s) URL, got {raw}"));
    }
    Ok(u)
}

/// The single allow-listed IPC command. The payload is untrusted: it is
/// deserialised into the closed `BridgeRequest` enum (unknown ops/fields are
/// rejected) and executed on a blocking worker, never on the UI thread.
#[tauri::command]
async fn console_bridge(
    state: tauri::State<'_, BrokerConfig>,
    request: serde_json::Value,
) -> Result<BridgeResponse, String> {
    let req: BridgeRequest = serde_json::from_value(request).map_err(|e| format!("rejected request: {e}"))?;
    let cfg = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || console_broker::handle(&cfg, req))
        .await
        .map_err(|e| format!("broker task failed: {e}"))
}

fn main() {
    let url = match hub_url() {
        Ok(u) => u,
        Err(e) => {
            eprintln!("command-hub-native: {e}");
            std::process::exit(2);
        }
    };
    let origin = url.origin();

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![console_bridge])
        .setup(move |app| {
            let data = app.path().app_data_dir()?;
            let state_dir = app.path().app_local_data_dir()?;
            let workdir_base = data.join("console");
            std::fs::create_dir_all(&workdir_base)?;
            app.manage(BrokerConfig {
                workdir_base,
                // Written by scripts/native/kvm-probe.sh --live (or a future in-app probe).
                kvm_state_file: state_dir.join("kvm-probe.json"),
                timeout: DEFAULT_TIMEOUT,
            });
            let nav_origin = origin.clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.clone()))
                .title("Command Hub")
                .inner_size(1440.0, 900.0)
                .min_inner_size(960.0, 600.0)
                // Never let the privileged window wander to another origin.
                .on_navigation(move |dest| dest.origin() == nav_origin)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Command Hub native shell");
}

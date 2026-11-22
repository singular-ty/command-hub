// Copyright 2026 Singular/ty Defense Solutions, LLC (Christian Wilford / s3v3n)
// SPDX-License-Identifier: Apache-2.0
//
// Declares the app's IPC command surface explicitly. Tauri generates an
// `allow-console-bridge` permission from this list; only commands listed here
// AND granted in capabilities/*.json are invokable from the webview.
fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["console_bridge"])),
    )
    .expect("tauri build script failed");
}

//! Tauri build script: app ACL manifest (one permission per command) and
//! build metadata for `app_info`.

use std::process::Command;

include!("src/command_names.rs");

fn git(args: &[&str]) -> Option<String> {
    let output = Command::new("git").args(args).output().ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_owned())
        .filter(|s| !s.is_empty())
}

fn main() {
    let commit = git(&["rev-parse", "--short=12", "HEAD"]).unwrap_or_else(|| "unknown".to_owned());
    let dirty = git(&["status", "--porcelain", "--untracked-files=no"]).is_some();
    let protobufs =
        git(&["rev-parse", "--short=12", "HEAD:protobufs"]).unwrap_or_else(|| "unknown".to_owned());
    println!(
        "cargo:rustc-env=ARBITER_GIT_COMMIT={commit}{}",
        if dirty { "-dirty" } else { "" }
    );
    println!("cargo:rustc-env=ARBITER_PROTOBUFS_TREE={protobufs}");

    let proto_manifest = "../../server/crates/arbiter-proto/Cargo.toml";
    println!("cargo:rerun-if-changed={proto_manifest}");
    let proto_version = std::fs::read_to_string(proto_manifest)
        .ok()
        .and_then(|toml| {
            toml.lines().find_map(|line| {
                line.trim()
                    .strip_prefix("version = \"")?
                    .strip_suffix('"')
                    .map(str::to_owned)
            })
        })
        .unwrap_or_else(|| "unknown".to_owned());
    println!("cargo:rustc-env=ARBITER_PROTO_VERSION={proto_version}");
    for path in ["HEAD", "index"] {
        if let Some(path) = git(&["rev-parse", "--git-path", path]) {
            println!("cargo:rerun-if-changed={path}");
        }
    }

    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("tauri build script failed");
}

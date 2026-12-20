//! The CSP a release build actually serves, checked on the embedded assets.
//!
//! Dev builds load `devUrl` and embed no assets (`cfg(dev)`), so this only
//! compiles with Tauri's `custom-protocol` feature, as `pnpm tauri build`
//! enables it:
//!
//! ```sh
//! pnpm build && cargo test --release --features tauri/custom-protocol --test release_csp
//! ```
#![cfg(not(dev))]

use std::collections::BTreeMap;

fn directives(csp: &str) -> BTreeMap<String, Vec<String>> {
    csp.split(';')
        .filter_map(|d| {
            let mut parts = d.split_whitespace();
            let name = parts.next()?.to_owned();
            Some((name, parts.map(str::to_owned).collect()))
        })
        .collect()
}

#[test]
#[expect(
    clippy::exit,
    reason = "`tauri::generate_context!` expands to a `process::exit` on asset errors"
)]
fn index_html_gets_a_style_nonce_and_a_strict_policy() {
    let app = tauri::test::mock_builder()
        .build(tauri::generate_context!())
        .expect("mock app");
    let first = app
        .asset_resolver()
        .get("index.html".to_owned())
        .expect("index.html is embedded");
    let html = String::from_utf8(first.bytes.clone()).expect("utf-8");
    let csp = first.csp_header.clone().expect("CSP header");
    let policy = directives(&csp);

    // The meta tag src/lib/csp.ts reads carries a nonce that style-src allows.
    let marker = r#"<meta name="arbiter-style-nonce" content=""#;
    let start = html.find(marker).expect("style nonce meta") + marker.len();
    let nonce = html
        .get(start..)
        .and_then(|rest| rest.split('"').next())
        .expect("nonce value");
    assert!(
        !nonce.is_empty() && nonce != "__TAURI_STYLE_NONCE__",
        "Tauri replaced the token: {nonce:?}"
    );
    let style = policy.get("style-src").expect("style-src");
    assert!(style.contains(&format!("'nonce-{nonce}'")), "{csp}");
    assert!(!style.iter().any(|s| s == "'unsafe-inline'"), "{csp}");

    // script-src: own origin (plus Tauri's hashes/nonces), never eval or
    // inline-anything, and no remote origins anywhere.
    let script = policy.get("script-src").expect("script-src");
    assert!(script.iter().any(|s| s == "'self'"), "{csp}");
    for source in script {
        assert!(
            source == "'self'" || source.starts_with("'nonce-") || source.starts_with("'sha256-"),
            "unexpected script source {source:?} in {csp}"
        );
    }
    for (name, sources) in &policy {
        for source in sources {
            let remote = source.starts_with("https:") || source.starts_with("http:");
            assert!(
                !remote || source == "http://ipc.localhost",
                "remote origin {source:?} in {name}: {csp}"
            );
            assert_ne!(source, "'unsafe-eval'", "{csp}");
        }
    }

    // A fresh nonce per load.
    let second = app
        .asset_resolver()
        .get("index.html".to_owned())
        .expect("index.html");
    assert_ne!(second.bytes, first.bytes, "nonce changes between loads");
}

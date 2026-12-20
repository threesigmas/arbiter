# AGENTS.md

Guidance for coding agents (Claude Code, Codex, …) working in this repository.

## Project Overview

Arbiter is a **permissioned signing service** for cryptocurrency wallets:

- **`server/`** — Rust gRPC daemon that holds encrypted keys and enforces policies
- **`operator-app/`** — operator app: Tauri 2 shell (`src-tauri/`, Rust) + strict TypeScript/React frontend (`src/`), with frontend types generated from Rust
- **`protobufs/`** — Protocol Buffer definitions shared between server and clients
- **`docs/`** — `ARCHITECTURE.md` (peer types, flows, threat model) and `IMPLEMENTATION.md`; treat them as the design source of truth and update them when behaviour changes
- **`scripts/`** — helper scripts, e.g. `gen_erc20_registry.py`

The vault never exposes key material; it only produces signatures when requests satisfy configured policies.

## Toolchain Setup

Tools are managed via [mise](https://mise.jdx.dev/). Install all required tools:
```sh
mise install
```

Key versions live in `mise.toml` (currently Rust 1.95.0 with clippy, protoc 29.6, Node 24, pnpm 12, diesel_cli 2.3.7 with `sqlite-bundled`, Python 3.14). Also provided there: `cargo-nextest`, `cargo-audit`, `cargo-vet`, `cargo-shear`, `cargo-mutants`, `cargo-features-manager`, `cargo-edit`, `ast-grep`.

## Server (Rust workspace at `server/`)

### Crates

| Crate | Purpose |
|---|---|
| `arbiter-proto` | Generated gRPC stubs + protobuf types (`tonic-prost-build`); also `ArbiterUrl`, `home_path()`, `BOOTSTRAP_PATH` |
| `arbiter-crypto` | Shared crypto primitives: `authn` (ML-DSA), `safecell` (hardened memory), `hashing::Hashable`, re-exported `x-wing` |
| `arbiter-macros` | `#[derive(Hashable)]` — canonical hashing of structs for the DB integrity layer |
| `arbiter-server` | Main daemon — actors, peers, DB, EVM policy engine, gRPC service implementation |
| `arbiter-client` | Rust client library for SDK clients (`ArbiterClient`, EVM wallet, key storage) |
| `arbiter-tokens-registry` | Generated ERC-20 token registry used by token-transfer policies |
| `arbiter-operator-client` | Headless async Rust client for the operator protocol (TLS pinned to the `ArbiterUrl` CA, ML-DSA auth via a pluggable signer, vault gate/session phases); no GUI dependencies |

Workspace lints (`server/Cargo.toml`) are strict: most of clippy `pedantic`/`nursery` plus a large restriction set. `as` casts, indexing/slicing, `dbg!`, float arithmetic and undocumented `unsafe` are denied or warned — expect to add an `#[expect(..., reason = "...")]` rather than to silence a lint globally.

### Common Commands

```sh
cd server

# Build
cargo build

# Run the server daemon
cargo run -p arbiter-server

# Run all tests (preferred over cargo test; CI uses --all-features)
cargo nextest run

# Run a single test
cargo nextest run <test_name>

# Lint (CI runs it with -D warnings)
cargo clippy --all -- -D warnings

# Security audit
cargo audit

# Supply-chain review (config in server/supply-chain/)
cargo vet

# Check unused dependencies
cargo shear

# Mutation testing
cargo mutants
```

### CI

GitHub Actions workflows in `.github/workflows/`: `server.yml` runs on `server/**`, `protobufs/**` and `mise.toml` changes with jobs `lint` (clippy), `test` (nextest, `--all-features`), `audit` and `vet`; `operator-app.yml` runs on `operator-app/**`, `protobufs/**`, `mise.toml` and the server crates the app builds on, with jobs `lint` (typecheck, eslint, lint-table and bindings checks, clippy) and `test` (vitest, `cargo test`, the release CSP test). `arbiter-operator-client`'s own tests run in `server.yml`'s `test` job. Tools are installed from `mise.toml` via `jdx/mise-action`.

### Architecture

The server is actor-based using the **kameo** crate. Long-lived state lives in `GlobalActors` (`src/actors/mod.rs`):

- **`Bootstrapper`** — one-time bootstrap token, written to `~/.arbiter/bootstrap_token` on first run
- **`Vault`** — encrypted root key and the Sealed/Unsealed state machine; on unseal decrypts the root key into a `memsafe`-backed `SafeCell`
- **`FlowCoordinator`** — cross-connection flow between operators and SDK clients
- **`OperatorRegistry`** — tracks currently connected operators
- **`EvmActor`** — EVM transaction policy enforcement and signing
- **`events`** — a `kameo_actors::MessageBus` (`DeliveryStrategy::Guaranteed`) for cross-actor notifications

Per-connection state lives under **`src/peers/`**, not `actors/`: `peers/client/` and `peers/operator/`, each with `auth` (challenge-response) and `session` (post-auth) sub-modules; the operator side additionally has `vault_gate/` for the unseal handshake.

The gRPC surface lives in **`src/grpc/`**, split per peer (`client/`, `operator/`, `common/`) and per direction (`inbound.rs` — requests to the daemon, `outbound.rs` — server-initiated streams), with `request_tracker.rs` correlating the two.

EVM logic is in `src/evm/`: `policies/ether_transfer/`, `policies/token_transfers/`, `abi.rs`, `safe_signer.rs`.

**Database:** SQLite via `diesel-async` + `bb8`. Schema in `src/db/schema.rs`, models in `src/db/models.rs`, embedded migrations in `crates/arbiter-server/migrations/`. DB file lives at `~/.arbiter/arbiter.sqlite`; tests use a temp-file DB via `db::create_test_pool()`.

Entity ids are newtypes generated by the `declare_id!` macro in `db::models` (`OperatorId`, `ChainId`, …), each a `#[repr(transparent)]` wrapper over `i32` with `to_raw`/`from_raw`. Pass these around instead of bare `i32`.

**Row integrity:** sensitive rows are covered by an HMAC-SHA256 envelope (`src/crypto/integrity/`, table `integrity_envelope`), keyed from the vault root key. A struct becomes coverable by deriving `arbiter_macros::Hashable` and implementing `Integrable` (`KIND` + `VERSION`). When adding or changing a covered entity, keep the derive and the payload version in sync — a mismatch surfaces as `PayloadVersionMismatch` or `MacMismatch` at runtime.

**Cryptography:**
- Authentication: **ML-DSA-87** (post-quantum, `arbiter-crypto::authn::v1`), challenge-response with per-peer nonce tracking
- Encryption at rest: XChaCha20-Poly1305, versioned modules (`crypto/encryption/v1.rs`) with a `schema_version` column for transparent migration on unseal
- Password KDF: Argon2
- Unseal transport: X25519 ephemeral key exchange (`peers/operator/vault_gate/`); `x-wing` (hybrid PQ KEM) is available via `arbiter-crypto`
- TLS: self-signed CA + leaf certificate (rustls + aws-lc-rs, `prefer-post-quantum`); clients pin the full CA certificate carried in `ArbiterUrl`

Crypto modules are versioned by convention: `mod.rs` re-exports the current `vN`. Add a `v(N+1)` rather than editing an existing version in place.

**Protocol:** gRPC with Protocol Buffers. `ArbiterUrl` encodes host, port, CA cert and bootstrap token into a single shareable string (printed to console on first run).

### Proto Regeneration

`arbiter-proto/build.rs` compiles `arbiter.proto`, `operator.proto`, `client.proto` and `evm.proto` (with their `shared/`, `operator/`, `client/` includes) on build:
```sh
cd server && cargo build -p arbiter-proto
```

### Database Migrations

```sh
# Create a new migration
diesel migration generate <name> --migration-dir crates/arbiter-server/migrations

# Run migrations manually (server also runs them on startup)
diesel migration run --migration-dir crates/arbiter-server/migrations
```

Pre-release policy: there is a single `init` migration and no deployed databases yet, so schema changes are made by editing that migration directly instead of stacking new ones. Regenerate `src/db/schema.rs` after changing it.

### Code Conventions

**`#[must_use]` Attribute:**
Apply the `#[must_use]` attribute to return types of functions where the return value is critical and should not be accidentally ignored. This is commonly used for:

- Methods that return `bool` indicating success/failure or validation state
- Any function where ignoring the return value indicates a logic error

Do not apply `#[must_use]` redundantly to items (types or functions) that are already annotated with `#[must_use]`.

Example:

```rust
#[must_use]
pub fn verify(&self, nonce: i32, context: &[u8], signature: &Signature) -> bool {
    // verification logic
}
```

This forces callers to either use the return value or explicitly ignore it with `let _ = ...;`, preventing silent failures.

## Operator App (Tauri 2 + TypeScript at `operator-app/`)

The operator app is how human operators bootstrap and unseal the vault, approve SDK clients and manage EVM wallets and grants. `operator-app/README.md` covers prerequisites, running against a local server, the check commands, release and mobile builds, and the security model; keep it accurate when those change.

- **`server/crates/arbiter-operator-client`** holds all protocol logic (it is a member of the `server/` workspace and is tested against the real server). Protocol changes go there, not in the shell.
- **`operator-app/src-tauri/`** is a thin shell in its **own Cargo workspace**: `#[tauri::command]`s, the connection supervisor, typed events, the `KeyStore` (OS keychain; the ML-DSA identity key never leaves Rust) and UI-facing DTOs. Its `[workspace.lints]` and `clippy.toml` must stay identical to `server/`'s (`pnpm lints:check`).
- **`operator-app/src/bindings.ts`** is generated by `tauri-specta` from the Rust commands, events and DTOs. Never edit it and never call `invoke` directly: the frontend only uses `commands.*` / `events.*` (ESLint forbids importing `@tauri-apps/api/core`). After changing a command, event or DTO run `pnpm bindings`; CI fails when the file is stale.
- **`operator-app/src/`** — React 19, TanStack Router (file-based, `src/routes/`) and Query, `react-hook-form` + `zod`, Tailwind v4. Screens live in `src/features/<area>/`, the UI kit in `src/components/`.
- **Brand**: the UI is built on the 3sigmas brand assets in `src/brand/` (logos, icons, fonts, tokens, motion and glass stylesheets, logo motion code); never edit those files. Colours come from brand tokens only — raw hex colours outside `src/brand/` fail `pnpm lint:hex`. Dark only; `--accent` is reserved for the single primary action per view. Motion and glass come from the kit's `css/motion.css` and `css/glass.css` (tokens, `animate-*` utilities, `.sg-*` classes) with no animation library: route changes are typed view transitions (`src/app/routeTransition.ts`; switching primary tabs slides in the direction of travel, with the app-level types and keyframes in `src/styles/app.css`), glass depth goes through `components/ui/glass.tsx` (at most two overlapping layers, never tinted), and every effect must keep its reduced-motion / solid-glass fallback. Review UI changes on the dev-only `/dev/design` route.
- **Arbiter logo and shell**: the Arbiter mark and lockup are React components in `src/components/brand/` (token colours, not brand files); the app icon source is `src-tauri/icons/source/arbiter-icon.svg` (regenerate with `pnpm tauri icon <svg>` then `pnpm icons:macos`). Every tab screen sets its title and single primary action through `ScreenBar` (`src/components/shell/`), and connection and vault state live only in the footer `StatusBar`. UI copy says apps, spending rules, requests, unlock and Settings for what the protocol calls SDK clients, grants, callouts, unseal and About.
- **Secrets**: passphrases go from an uncontrolled input straight into one command and are zeroized in Rust; never put them (or `arbiter://` URLs, which may carry the bootstrap token) in React state, the query cache, logs or storage.
- The bundle identifier `io.threesigmas.arbiter` is defined once, in `src-tauri/tauri.conf.json`; Rust reads it from the Tauri config.

### Common Commands

```sh
cd operator-app
pnpm install

# Run the app with hot reload (needs Tauri's system libraries, see README.md)
pnpm tauri dev

# Regenerate src/bindings.ts after editing commands, events or DTOs
pnpm bindings            # or: mise run bindings

# Checks (all run in CI)
pnpm typecheck && pnpm lint && pnpm test
pnpm lints:check && pnpm bindings:check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
pnpm test:csp

# Release build (deb + rpm on Linux)
pnpm tauri build
```

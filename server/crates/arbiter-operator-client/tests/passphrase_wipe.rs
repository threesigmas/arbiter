//! A [`Passphrase`]'s heap buffer must be wiped before it is freed on every
//! path: plain drop, an early error return, and a dropped (cancelled) future.
//!
//! This test binary installs a global allocator that, when one watched
//! allocation is freed, records whether its bytes were all zero at that point.

mod common;

use arbiter_operator_client::{
    ConnectionPhase, Error, InMemorySigner, Passphrase,
    safecell::{SafeCell, SafeCellHandle as _},
};
use common::{bootstrapped_operator, start_server, within};

use std::{
    alloc::{GlobalAlloc, Layout, System},
    sync::atomic::{AtomicU8, AtomicUsize, Ordering},
};

const NOT_FREED: u8 = 0;
const WIPED: u8 = 1;
const NOT_WIPED: u8 = 2;

/// Address of the watched allocation (0: none).
static WATCHED: AtomicUsize = AtomicUsize::new(0);
static OUTCOME: AtomicU8 = AtomicU8::new(NOT_FREED);
/// Tests share the watch slot; run them one at a time.
static SERIAL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

struct WatchingAllocator;

// SAFETY: forwards every call to `System` unchanged; `dealloc` only reads the
// block (still live) before forwarding.
unsafe impl GlobalAlloc for WatchingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        // SAFETY: same contract as the caller's.
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        let watched = WATCHED.load(Ordering::SeqCst);
        if watched != 0 && ptr.addr() == watched {
            WATCHED.store(0, Ordering::SeqCst);
            // SAFETY: `ptr` was allocated with `layout` and is still live
            // until the `System.dealloc` below.
            let bytes = unsafe { std::slice::from_raw_parts(ptr, layout.size()) };
            let outcome = if bytes.iter().all(|&b| b == 0) {
                WIPED
            } else {
                NOT_WIPED
            };
            OUTCOME.store(outcome, Ordering::SeqCst);
        }
        // SAFETY: same contract as the caller's.
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static ALLOCATOR: WatchingAllocator = WatchingAllocator;

/// A secret buffer whose heap allocation is watched from now on.
fn watched_secret() -> Vec<u8> {
    let bytes = b"correct horse battery staple".to_vec();
    OUTCOME.store(NOT_FREED, Ordering::SeqCst);
    WATCHED.store(bytes.as_ptr().addr(), Ordering::SeqCst);
    bytes
}

fn outcome() -> u8 {
    OUTCOME.load(Ordering::SeqCst)
}

#[tokio::test]
async fn detector_sees_an_unwiped_safe_cell_vec() {
    let _serial = SERIAL.lock().await;
    // Control: the pre-fix representation frees its heap buffer unwiped
    // (memsafe only zeroes the `Vec` header).
    let cell = SafeCell::new(watched_secret());
    drop(cell);
    assert_eq!(outcome(), NOT_WIPED, "SafeCell<Vec<u8>> leaks the plaintext");
}

#[tokio::test]
async fn dropped_passphrase_is_wiped() {
    let _serial = SERIAL.lock().await;
    let mut passphrase = Passphrase::new(watched_secret());
    assert_eq!(passphrase.len(), 28, "bytes moved in unchanged");
    drop(passphrase);
    assert_eq!(outcome(), WIPED, "buffer wiped before free");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn passphrase_is_wiped_on_error_and_cancellation() {
    let _serial = SERIAL.lock().await;
    let server = start_server().await;
    let signer = InMemorySigner::generate();
    let client = bootstrapped_operator(&server, &signer).await;

    // Early error return: unseal is refused locally in a session.
    let result = within(client.unseal(Passphrase::new(watched_secret()))).await;
    assert!(
        matches!(
            result,
            Err(Error::WrongPhase {
                required: ConnectionPhase::VaultGate,
                ..
            })
        ),
        "unseal refused in session: {result:?}"
    );
    assert_eq!(outcome(), WIPED, "wiped on the WrongPhase path");

    // Cancellation: the future owning the passphrase is dropped unpolled
    // (what a timeout does to a pending call).
    let future = client.bootstrap(Passphrase::new(watched_secret()));
    assert_eq!(outcome(), NOT_FREED, "still owned by the future");
    drop(future);
    assert_eq!(outcome(), WIPED, "wiped when the future is dropped");

    client.close().await;
}

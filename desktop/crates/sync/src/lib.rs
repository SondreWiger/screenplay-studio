//! Northem sync: the Screenplay Studio op-log protocol in Rust.
//!
//! The same rules as the server (`src/lib/sync`), the iPhone app and the
//! Android app. `tests/vectors.rs` holds this crate to `docs/sync-vectors.json`,
//! the fixture every client must reproduce. See `docs/sync.md`.

pub mod client;
pub mod engine;
pub mod keys;
pub mod merge;
pub mod ops;

pub use client::{ScriptSyncClient, SyncSnapshot, SyncTransport};
pub use engine::{apply_ops, conflict_mark, ordered, replay, ApplyContext, ApplyOutcome, ScriptState};
pub use keys::{key_between, keys_between, legacy_sort_key};
pub use ops::*;

/// Runs a future whose I/O is already done (tests, in-memory transports).
#[doc(hidden)]
pub fn block_on_ready<F: std::future::Future>(f: F) -> F::Output {
    use std::task::{Context, Poll, RawWaker, RawWakerVTable, Waker};
    fn noop(_: *const ()) {}
    fn clone(p: *const ()) -> RawWaker { RawWaker::new(p, &VTABLE) }
    static VTABLE: RawWakerVTable = RawWakerVTable::new(clone, noop, noop, noop);
    let waker = unsafe { Waker::from_raw(RawWaker::new(std::ptr::null(), &VTABLE)) };
    let mut cx = Context::from_waker(&waker);
    let mut f = std::pin::pin!(f);
    loop {
        if let Poll::Ready(v) = f.as_mut().poll(&mut cx) { return v; }
    }
}

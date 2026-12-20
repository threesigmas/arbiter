//! Desktop entry point; the app lives in the library (mobile builds use the
//! library's `mobile_entry_point`).

// Prevents an additional console window on Windows in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    arbiter_operator_app_lib::run();
}

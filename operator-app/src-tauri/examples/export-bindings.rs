//! Writes `operator-app/src/bindings.ts` without starting the Tauri runtime.
//!
//! `export-bindings` writes the file; `export-bindings --check` exits with
//! status 1 if the committed file differs from what the Rust code generates.

use std::process::ExitCode;

fn main() -> ExitCode {
    let path = arbiter_operator_app_lib::bindings::default_path();
    let check = std::env::args().skip(1).any(|a| a == "--check");
    let result = if check {
        arbiter_operator_app_lib::bindings::check(&path).inspect(|&fresh| {
            if fresh {
                println!("{} is up to date", path.display());
            } else {
                eprintln!(
                    "{} is stale: run `pnpm bindings` and commit the result",
                    path.display()
                );
            }
        })
    } else {
        arbiter_operator_app_lib::bindings::export(&path).map(|()| {
            println!("wrote {}", path.display());
            true
        })
    };
    match result {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::FAILURE,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

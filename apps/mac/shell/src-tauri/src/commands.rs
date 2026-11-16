//! Tauri commands exposed to the shell webview.
//!
//! The Rust side contains NO checking, rule, score or insight computation —
//! SPEC section 2 requires all of that to be deterministic TypeScript running
//! locally in the webview. The only command here reads the current system
//! selection through the local Swift accessibility helper over stdin/stdout.
//! No networking is used.

use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};

/// A selection reported by the Swift helper for a `get_selection` request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Selection {
    pub text: String,
    pub start: usize,
    pub end: usize,
}

/// Location of the helper binary built by the `mac-selection` task, relative
/// to this crate's manifest directory (`apps/mac/shell/src-tauri`).
const HELPER_RELATIVE_PATH: &str = "../../selection/quill-selection";

/// The newline-delimited request understood by the helper.
const GET_SELECTION_REQUEST: &str = "{\"cmd\":\"get_selection\"}";

fn helper_path() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(HELPER_RELATIVE_PATH)
}

/// Read the system-wide text selection via the local accessibility helper.
///
/// Returns an error string (rather than panicking) so the webview can surface a
/// friendly message if Accessibility permission has not been granted. The
/// selected text is handed back to the webview, which performs every check in
/// TypeScript — Rust never receives text for analysis.
#[tauri::command]
pub fn check_selection() -> Result<Selection, String> {
    let mut child = Command::new(helper_path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|err| format!("failed to start selection helper: {err}"))?;

    {
        let stdin = child
            .stdin
            .as_mut()
            .ok_or("selection helper stdin unavailable")?;
        writeln!(stdin, "{}", GET_SELECTION_REQUEST)
            .map_err(|err| format!("failed to write to selection helper: {err}"))?;
    }

    let stdout = child
        .stdout
        .take()
        .ok_or("selection helper stdout unavailable")?;
    let mut line = String::new();
    BufReader::new(stdout)
        .read_line(&mut line)
        .map_err(|err| format!("failed to read selection helper response: {err}"))?;

    child
        .wait()
        .map_err(|err| format!("failed to wait for selection helper: {err}"))?;

    serde_json::from_str(line.trim())
        .map_err(|err| format!("invalid selection helper response: {err}"))
}

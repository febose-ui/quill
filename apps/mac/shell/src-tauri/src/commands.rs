//! Tauri commands exposed to the shell webview.
//!
//! The Rust side contains NO checking, rule, score or insight computation —
//! SPEC section 2 requires all of that to be deterministic TypeScript running
//! locally in the webview. The only jobs here are (1) reading the current
//! system selection and (2) writing a replacement back, both through the local
//! Swift accessibility helper over stdin/stdout. No networking is used.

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
/// to this crate's manifest directory (`apps/mac/shell/src-tauri`). This is the
/// canonical output path: `apps/mac/selection/quill-selection` (see `build.sh`).
const HELPER_RELATIVE_PATH: &str = "../../selection/quill-selection";

/// How long macOS gets to bring the previous app forward after Quill hides.
#[cfg(target_os = "macos")]
const FOCUS_RETURN_DELAY: std::time::Duration = std::time::Duration::from_millis(150);

/// The newline-delimited request understood by the helper for reading.
const GET_SELECTION_REQUEST: &str = "{\"cmd\":\"get_selection\"}";

/// A `replace_selection` request: the text is JSON-encoded to avoid escaping bugs.
#[derive(Debug, Serialize)]
struct ReplaceSelectionRequest<'a> {
    cmd: &'a str,
    text: &'a str,
    /// Text the selection must still hold; the helper refuses to write otherwise.
    #[serde(skip_serializing_if = "Option::is_none")]
    expected: Option<&'a str>,
}

/// Every possible single-line reply from the Swift helper. The helper emits a
/// `Selection` for `get_selection`, an `{"error": "..."}` line for failures
/// (e.g. missing Accessibility permission) and `{"ok": true}` for a write.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum HelperReply {
    Selection(Selection),
    Error { error: String },
    Ok { ok: bool },
}

fn helper_path() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(HELPER_RELATIVE_PATH)
}

/// Spawn the local helper, write one request line and return its one reply line.
fn run_helper(request: &str) -> Result<String, String> {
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
        writeln!(stdin, "{}", request)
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

    Ok(line)
}

/// Parse a single NDJSON reply line into a typed variant. Error replies are
/// no longer mis-parsed as a `Selection` (which used to produce an opaque
/// "missing field `text`" serde error).
fn parse_reply(line: &str) -> Result<HelperReply, String> {
    serde_json::from_str(line.trim())
        .map_err(|err| format!("invalid selection helper response: {err}"))
}

/// Turn a helper error code into a clear, user-facing message for the webview.
fn friendly_error(code: &str) -> String {
    match code {
        "accessibility_not_authorized" => concat!(
            "Accessibility permission is not granted. Enable Quill under ",
            "System Settings > Privacy & Security > Accessibility, then restart the app."
        )
        .to_string(),
        "selection_unavailable" => "No text is selected in the active application.".to_string(),
        "invalid_json" => "The selection helper received an invalid request.".to_string(),
        "selection_changed" => concat!(
            "The selection has changed since Quill read it, so nothing was replaced. ",
            "Select the text and press the shortcut again."
        )
        .to_string(),
        "missing_text" => "No replacement text was supplied.".to_string(),
        "unknown_command" => "The selection helper received an unknown command.".to_string(),
        other => format!("Selection helper error: {other}"),
    }
}

/// Read the system-wide text selection via the local accessibility helper.
///
/// Returns an error string (rather than panicking) so the webview can surface a
/// friendly message if Accessibility permission has not been granted. The
/// selected text is handed back to the webview, which performs every check in
/// TypeScript — Rust never receives text for analysis.
#[tauri::command(async)]
pub fn check_selection(window: tauri::Window) -> Result<Selection, String> {
    let reply = run_helper(GET_SELECTION_REQUEST);
    // The window starts hidden. Show it only once the selection has been read,
    // and for failures too, so the permission message can be seen.
    let _ = window.show();
    let line = reply?;
    match parse_reply(&line)? {
        HelperReply::Selection(selection) => Ok(selection),
        HelperReply::Error { error } => Err(friendly_error(&error)),
        HelperReply::Ok { .. } => Err("unexpected selection helper reply for get_selection".into()),
    }
}

/// Replace the current system selection with `text` via the local helper.
///
/// The webview supplies the fully corrected text (it owns all checking logic);
/// Rust only forwards the write to the accessibility helper.
///
/// The helper writes to the frontmost app, and clicking Apply makes that Quill.
/// Hiding Quill hands focus back to the app the selection came from.
#[tauri::command(async)]
pub fn replace_selection(
    app: tauri::AppHandle,
    text: String,
    expected: Option<String>,
) -> Result<bool, String> {
    let request = serde_json::to_string(&ReplaceSelectionRequest {
        cmd: "replace_selection",
        text: &text,
        expected: expected.as_deref(),
    })
    .map_err(|err| format!("failed to encode selection helper request: {err}"))?;

    #[cfg(target_os = "macos")]
    {
        let _ = app.hide();
        std::thread::sleep(FOCUS_RETURN_DELAY);
    }
    let reply = run_helper(&request);
    #[cfg(target_os = "macos")]
    let _ = app.show();
    #[cfg(not(target_os = "macos"))]
    let _ = app;

    let line = reply?;
    match parse_reply(&line)? {
        HelperReply::Ok { ok } => Ok(ok),
        HelperReply::Error { error } => Err(friendly_error(&error)),
        HelperReply::Selection(_) => Err("unexpected selection helper reply for replace_selection".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn helper_path_is_the_canonical_non_bin_location() {
        assert_eq!(HELPER_RELATIVE_PATH, "../../selection/quill-selection");
        assert!(!helper_path().to_string_lossy().contains("/bin/"));
        assert!(helper_path().ends_with("selection/quill-selection"));
    }

    #[test]
    fn parses_a_selection_reply() {
        let reply = parse_reply(r#"{"text":"Hello world","start":0,"end":5}"#).unwrap();
        match reply {
            HelperReply::Selection(selection) => {
                assert_eq!(
                    selection,
                    Selection {
                        text: "Hello world".into(),
                        start: 0,
                        end: 5,
                    }
                );
            }
            other => panic!("expected a selection, got {other:?}"),
        }
    }

    #[test]
    fn parses_an_accessibility_permission_error() {
        let reply = parse_reply(r#"{"error":"accessibility_not_authorized"}"#).unwrap();
        match reply {
            HelperReply::Error { error } => assert_eq!(error, "accessibility_not_authorized"),
            other => panic!("expected an error reply, got {other:?}"),
        }
    }

    #[test]
    fn parses_other_error_and_ok_replies() {
        match parse_reply(r#"{"error":"selection_unavailable"}"#).unwrap() {
            HelperReply::Error { error } => assert_eq!(error, "selection_unavailable"),
            other => panic!("expected an error reply, got {other:?}"),
        }
        match parse_reply(r#"{"ok":true}"#).unwrap() {
            HelperReply::Ok { ok } => assert!(ok),
            other => panic!("expected an ok reply, got {other:?}"),
        }
    }

    #[test]
    fn malformed_reply_is_a_distinct_parse_error() {
        let err = parse_reply("not json").unwrap_err();
        assert!(err.starts_with("invalid selection helper response:"));
    }

    #[test]
    fn permission_error_has_a_clear_message() {
        let message = friendly_error("accessibility_not_authorized");
        assert!(message.to_lowercase().contains("accessibility"));
        assert!(message.contains("System Settings"));
    }

    #[test]
    fn replace_request_is_valid_ndjson_with_escaped_text() {
        let request = ReplaceSelectionRequest {
            cmd: "replace_selection",
            text: "a \"quoted\" line\nsecond line",
            expected: None,
        };
        let line = serde_json::to_string(&request).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&line).unwrap();
        assert_eq!(parsed["cmd"], "replace_selection");
        assert_eq!(parsed["text"], "a \"quoted\" line\nsecond line");
        assert!(!line.contains('\n'));
        assert!(parsed.get("expected").is_none());
    }

    #[test]
    fn replace_request_carries_the_text_it_expects_to_replace() {
        let request = ReplaceSelectionRequest {
            cmd: "replace_selection",
            text: "the",
            expected: Some("teh"),
        };
        let parsed: serde_json::Value =
            serde_json::from_str(&serde_json::to_string(&request).unwrap()).unwrap();
        assert_eq!(parsed["expected"], "teh");
        assert!(friendly_error("selection_changed").contains("nothing was replaced"));
    }
}

//! Tauri commands exposed to the shell webview.
//!
//! `check_selection` launches the local Swift accessibility helper and asks it
//! for the current system selection over stdin. `check_text` runs a small,
//! deterministic, local rule engine over supplied text and returns a
//! serializable result/insights payload for the two webview panels. Neither
//! command uses networking.

use std::collections::BTreeMap;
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
/// friendly message if Accessibility permission has not been granted.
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

// ---------------------------------------------------------------------------
// Local, deterministic rule engine backing the `check_text` IPC command.
//
// These structs mirror the shared `@quill/core` contract exactly (camelCase on
// the wire) so the webview can hand the payload straight to the two panels.
// The engine is pure local computation: no model, no AI, no network.
// ---------------------------------------------------------------------------

/// One accept-able alternative, mirroring the shared `Replacement` contract.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Replacement {
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

/// A single finding, mirroring the shared `Issue` contract.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub rule_id: String,
    pub category: String,
    pub severity: String,
    pub title: String,
    pub message: String,
    pub start: usize,
    pub end: usize,
    pub original: String,
    pub replacements: Vec<Replacement>,
}

/// A check result, mirroring the shared `CheckResult` contract.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckResult {
    pub text: String,
    pub issues: Vec<Issue>,
}

/// Grammarly-style scores, all finite and in [0, 100].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoreSet {
    pub clarity: f64,
    pub engagement: f64,
    pub delivery: f64,
    pub overall: f64,
}

/// A locally detected tone (heuristic word lists, never a model).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToneResult {
    pub label: String,
    pub confidence: f64,
    pub evidence: Vec<String>,
}

/// Basic document statistics, mirroring the shared `TextStats` contract.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextStats {
    pub words: usize,
    pub characters: usize,
    pub sentences: usize,
    pub paragraphs: usize,
    pub reading_minutes: usize,
}

/// Serializable aggregate, mirroring the shared `InsightsPayload` contract.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InsightsPayload {
    pub scores: ScoreSet,
    pub tone: ToneResult,
    pub stats: TextStats,
    pub category_counts: BTreeMap<String, usize>,
    pub goal_adherence: f64,
    pub issue_count: usize,
}

/// The complete payload returned to the webview for rendering both panels.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckPayload {
    pub result: CheckResult,
    pub insights: InsightsPayload,
}

/// Clamp to a finite value in [0, 100] (non-finite maps to 0).
fn clamp_percent(value: f64) -> f64 {
    if !value.is_finite() {
        return 0.0;
    }
    value.max(0.0).min(100.0)
}

/// Lowercase ASCII word tokens with their byte offsets into `text`.
fn tokens(text: &str) -> Vec<(String, usize, usize)> {
    let bytes = text.as_bytes();
    let mut found = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index].is_ascii_alphabetic() {
            let start = index;
            while index < bytes.len() && bytes[index].is_ascii_alphabetic() {
                index += 1;
            }
            found.push((text[start..index].to_ascii_lowercase(), start, index));
        } else {
            index += 1;
        }
    }
    found
}

/// Byte spans of sentences, each ending after `.`, `!` or `?`.
fn sentence_spans(text: &str) -> Vec<(usize, usize)> {
    let bytes = text.as_bytes();
    let mut spans = Vec::new();
    let mut start = 0;
    for (index, byte) in bytes.iter().enumerate() {
        if *byte == b'.' || *byte == b'!' || *byte == b'?' {
            let end = index + 1;
            if !text[start..end].trim().is_empty() {
                spans.push((start, end));
            }
            start = end;
        }
    }
    if start < bytes.len() && !text[start..].trim().is_empty() {
        spans.push((start, bytes.len()));
    }
    spans
}

/// A tiny offline misspelling map used by the spelling rule.
const MISSPELLINGS: &[(&str, &str)] = &[
    ("teh", "the"),
    ("recieve", "receive"),
    ("seperate", "separate"),
    ("definately", "definitely"),
    ("occured", "occurred"),
    ("wich", "which"),
    ("thier", "their"),
    ("freind", "friend"),
];

/// Run the local rules over `text`, returning issues sorted by start offset.
fn find_issues(text: &str) -> Vec<Issue> {
    let words = tokens(text);
    let mut issues = Vec::new();

    // Spelling: a small, deterministic offline dictionary of common typos.
    for (word, start, end) in &words {
        for (wrong, right) in MISSPELLINGS {
            if word == wrong {
                issues.push(Issue {
                    rule_id: "misspelling".to_string(),
                    category: "spelling".to_string(),
                    severity: "warning".to_string(),
                    title: "Possible misspelling".to_string(),
                    message: format!("Did you mean '{right}'?"),
                    start: *start,
                    end: *end,
                    original: text[*start..*end].to_string(),
                    replacements: vec![Replacement {
                        value: (*right).to_string(),
                        label: Some((*right).to_string()),
                    }],
                });
                break;
            }
        }
    }

    // Grammar: repeated adjacent words with only whitespace between them.
    for pair in words.windows(2) {
        let (prev, start, prev_end) = &pair[0];
        let (current, current_start, end) = &pair[1];
        // Only the gap between the two words may be whitespace.
        if prev == current && text[*prev_end..*current_start].chars().all(char::is_whitespace) {
            issues.push(Issue {
                rule_id: "repeated-word".to_string(),
                category: "grammar".to_string(),
                severity: "suggestion".to_string(),
                title: "Repeated word".to_string(),
                message: "This word appears twice in a row.".to_string(),
                start: *start,
                end: *end,
                original: text[*start..*end].to_string(),
                replacements: vec![Replacement {
                    value: prev.clone(),
                    label: Some(prev.clone()),
                }],
            });
        }
    }

    // Style: flag very long sentences.
    for (start, end) in sentence_spans(text) {
        if tokens(&text[start..end]).len() > 30 {
            issues.push(Issue {
                rule_id: "long-sentence".to_string(),
                category: "style".to_string(),
                severity: "suggestion".to_string(),
                title: "Long sentence".to_string(),
                message: "Consider splitting this sentence for clarity.".to_string(),
                start,
                end,
                original: text[start..end].to_string(),
                replacements: Vec::new(),
            });
        }
    }

    issues.sort_by(|a, b| a.start.cmp(&b.start).then_with(|| a.rule_id.cmp(&b.rule_id)));
    issues
}

/// Compute document statistics from `text`.
fn compute_stats(text: &str) -> TextStats {
    let words = tokens(text).len();
    let characters = text.chars().count();
    let sentences = sentence_spans(text).len();
    let paragraphs = text
        .split("\n\n")
        .filter(|block| !block.trim().is_empty())
        .count();
    let reading_minutes = if words == 0 {
        0
    } else {
        ((words + 199) / 200).max(1)
    };
    TextStats {
        words,
        characters,
        sentences,
        paragraphs,
        reading_minutes,
    }
}

/// Categories of heuristic tone words, in priority order.
const TONE_WORDS: &[(&str, &[&str])] = &[
    (
        "formal",
        &["therefore", "however", "thus", "moreover", "regarding", "sincerely"],
    ),
    (
        "friendly",
        &["thanks", "thank", "happy", "glad", "please", "appreciate", "welcome"],
    ),
    (
        "confident",
        &["definitely", "certainly", "clearly", "confident", "must"],
    ),
    ("hesitant", &["maybe", "perhaps", "might", "possibly", "unsure"]),
];

/// Detect a tone heuristically from local word lists. Never a model.
fn detect_tone(words: &[(String, usize, usize)]) -> ToneResult {
    let mut best_label = "neutral".to_string();
    let mut best_hits = 0usize;
    let mut best_evidence: Vec<String> = Vec::new();

    for (label, cues) in TONE_WORDS {
        let mut evidence = Vec::new();
        for (word, _, _) in words {
            if cues.contains(&word.as_str()) && !evidence.contains(word) {
                evidence.push(word.clone());
            }
        }
        if evidence.len() > best_hits {
            best_hits = evidence.len();
            best_label = (*label).to_string();
            best_evidence = evidence;
        }
    }

    let total = words.len();
    let confidence = if total == 0 || best_hits == 0 {
        0.0
    } else {
        (best_hits as f64 / total as f64).min(1.0)
    };

    ToneResult {
        label: best_label,
        confidence,
        evidence: best_evidence,
    }
}

/// Run the whole local engine and produce the payload the webview renders.
fn analyze(text: &str) -> CheckPayload {
    let issues = find_issues(text);
    let stats = compute_stats(text);
    let words = tokens(text);

    let density = if stats.words == 0 {
        0.0
    } else {
        issues.len() as f64 / stats.words as f64 * 100.0
    };
    let clarity = clamp_percent(100.0 - density * 3.0);
    let engagement = clamp_percent(95.0 - density * 2.0);
    let delivery = clamp_percent(98.0 - density * 2.5);
    let overall = clamp_percent((clarity + engagement + delivery) / 3.0);

    let mut category_counts: BTreeMap<String, usize> = BTreeMap::new();
    for issue in &issues {
        *category_counts.entry(issue.category.clone()).or_insert(0) += 1;
    }

    // Compute the aggregate numbers before moving `issues` into the result.
    let issue_count = issues.len();
    let goal_adherence = clamp_percent(100.0 - issue_count as f64 * 12.0);
    let tones = detect_tone(&words);

    CheckPayload {
        result: CheckResult {
            text: text.to_string(),
            issues,
        },
        insights: InsightsPayload {
            scores: ScoreSet {
                clarity,
                engagement,
                delivery,
                overall,
            },
            tone: tones,
            stats,
            category_counts,
            goal_adherence,
            issue_count,
        },
    }
}

/// Tauri command: run the local, rule-based engine over `text`.
///
/// Always succeeds; a failure would only come from the webview side, so the
/// payload is returned directly and serde serializes it over local IPC.
#[tauri::command]
pub fn check_text(text: String) -> CheckPayload {
    analyze(&text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_common_local_issues_with_valid_offsets() {
        let payload = analyze("teh the the cat");
        let issues = &payload.result.issues;
        assert_eq!(issues.len(), 2);

        let spelling = issues.iter().find(|issue| issue.rule_id == "misspelling").unwrap();
        assert_eq!(spelling.original, "teh");
        assert_eq!(&payload.result.text[spelling.start..spelling.end], "teh");
        assert_eq!(spelling.replacements[0].value, "the");

        let repeated = issues.iter().find(|issue| issue.rule_id == "repeated-word").unwrap();
        assert_eq!(repeated.original, "the the");
        assert_eq!(&payload.result.text[repeated.start..repeated.end], "the the");
    }

    #[test]
    fn empty_text_is_finite_and_has_no_issues() {
        let payload = analyze("");
        assert!(payload.result.issues.is_empty());
        assert_eq!(payload.insights.issue_count, 0);
        assert_eq!(payload.insights.stats.words, 0);
        assert!(payload.insights.scores.overall.is_finite());
        assert_eq!(payload.insights.tone.label, "neutral");
        assert!(payload.insights.category_counts.is_empty());
    }

    #[test]
    fn counts_sum_to_issue_count_and_scores_are_bounded() {
        let payload = analyze("teh the the. We recieve this.");
        let sum: usize = payload.insights.category_counts.values().sum();
        assert_eq!(sum, payload.insights.issue_count);
        for score in [
            payload.insights.scores.clarity,
            payload.insights.scores.engagement,
            payload.insights.scores.delivery,
            payload.insights.scores.overall,
            payload.insights.goal_adherence,
        ] {
            assert!(score >= 0.0 && score <= 100.0);
        }
    }
}

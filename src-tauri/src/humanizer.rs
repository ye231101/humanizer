//! Client for the humanizeai.pro `/api/process` endpoint.
//!
//! Ported from `humanize.py`: code blocks and patterns that trip the site's
//! Cloudflare WAF are swapped for opaque placeholders before the text is sent,
//! and restored in the rewritten text. The whole document goes out in a single
//! request so the service sees the full context.

use std::sync::LazyLock;
use std::time::Duration;

use regex::{Captures, Regex};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const SERVICE_URL: &str = "https://www.humanizeai.pro";
const API_ENDPOINT: &str = "https://www.humanizeai.pro/api/process";
pub const MAX_ATTEMPTS: u32 = 3;

/// Rewrite level values (`mode`); the site labels them Quality, Balanced and Max.
pub const MODES: [&str; 3] = ["quality", "balanced", "bypass"];
/// Writing level values (`writingLevel`); leaving it unset is the site's "Default".
pub const WRITING_LEVELS: [&str; 4] = ["simple", "standard", "advanced", "academic"];
/// Tone values, sent as the API's `style` parameter.
pub const TONES: [&str; 8] = ["standard", "academic", "simple", "flowing", "informal", "formal", "expand", "shorten"];

/// The site's Rewrite level, Writing level and Tone controls.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct RewriteOptions {
    /// API `mode`.
    pub mode: String,
    /// API `writingLevel`; `None` leaves it out of the request ("Default").
    pub writing_level: Option<String>,
    /// API `style`.
    pub tone: String,
}

impl Default for RewriteOptions {
    fn default() -> Self {
        Self { mode: "bypass".into(), writing_level: None, tone: "standard".into() }
    }
}

impl RewriteOptions {
    /// Replaces unknown values with the defaults.
    pub fn sanitized(self) -> Self {
        let defaults = Self::default();
        Self {
            mode: if MODES.contains(&self.mode.as_str()) { self.mode } else { defaults.mode },
            writing_level: self.writing_level.filter(|level| WRITING_LEVELS.contains(&level.as_str())),
            tone: if TONES.contains(&self.tone.as_str()) { self.tone } else { defaults.tone },
        }
    }
}

/// Segments that must reach the output unchanged, applied in this order
/// (identical to `_protect_content` in humanize.py).
static PROTECT_PATTERNS: LazyLock<Vec<Regex>> = LazyLock::new(|| {
    [
        r"(?s)```.*?```",                       // fenced code blocks
        r"`[^`]+`",                             // inline code spans
        r"(?m)^    .+\n(?:^    .+\n|^\s*\n)*", // indented code blocks
        r"\$\{\{.*?\}\}",                       // ${{ ... }}   (Cloudflare WAF)
        r"(?s)%\{.*?%\}",                       // %{ ... %}    (Cloudflare WAF)
        r"%[{}]",                               // stray %{ / %}
        r"<[A-Z][A-Z0-9_,*]+>",                 // <UPPERCASE> tags (WAF sees HTML)
        r"<[a-z]\w*>",                          // <ival>-style type tags
        r"%%|%(?:token|left|right|nonassoc|type|prec|start|union)\b", // Bison directives
    ]
    .iter()
    .map(|pattern| Regex::new(pattern).expect("valid protect pattern"))
    .collect()
});

/// Matches placeholders even if the service changed their case or spacing.
static PLACEHOLDER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)XYZPH\s?(\d{4,6})\s?ZYX").expect("valid placeholder pattern"));

fn placeholder(index: usize) -> String {
    format!("XYZPH{index:04}ZYX")
}

/// Replaces protected segments with placeholders. Returns the text to send
/// and the original segments, indexed by placeholder number.
pub fn protect(text: &str) -> (String, Vec<String>) {
    let mut saved: Vec<String> = Vec::new();
    let mut current = text.to_owned();
    for pattern in PROTECT_PATTERNS.iter() {
        if !pattern.is_match(&current) {
            continue;
        }
        current = pattern
            .replace_all(&current, |caps: &Captures| {
                saved.push(caps[0].to_owned());
                placeholder(saved.len() - 1)
            })
            .into_owned();
    }
    (current, saved)
}

/// Puts protected segments back. Returns the text and how many segments were
/// dropped by the service and could not be restored.
pub fn restore(text: &str, saved: &[String]) -> (String, usize) {
    let mut restored = vec![false; saved.len()];
    let mut current = text.to_owned();
    // A later segment can contain an earlier placeholder (e.g. an indented
    // block around a fenced one), so expand until nothing changes.
    for _ in 0..8 {
        let mut changed = false;
        let next = PLACEHOLDER
            .replace_all(&current, |caps: &Captures| {
                match caps[1].parse::<usize>().ok().filter(|i| *i < saved.len()) {
                    Some(i) => {
                        restored[i] = true;
                        changed = true;
                        saved[i].clone()
                    }
                    None => caps[0].to_owned(),
                }
            })
            .into_owned();
        current = next;
        if !changed {
            break;
        }
    }
    let missing = restored.iter().filter(|done| !**done).count();
    (current, missing)
}

pub fn word_count(text: &str) -> usize {
    text.split_whitespace().count()
}

#[derive(Debug, Clone, PartialEq)]
pub struct ApiError {
    pub message: String,
    pub retryable: bool,
}

impl ApiError {
    fn retryable(message: impl Into<String>) -> Self {
        Self { message: message.into(), retryable: true }
    }

    fn fatal(message: impl Into<String>) -> Self {
        Self { message: message.into(), retryable: false }
    }
}

#[derive(Debug)]
struct ApiOutput {
    text: String,
    ai_score: Option<f64>,
}

#[derive(Debug)]
pub struct Outcome {
    pub text: String,
    pub ai_score: Option<f64>,
    /// Protected segments the service dropped from its output.
    pub missing_segments: usize,
}

pub fn build_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("Humanizer/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(180))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

fn session_id() -> String {
    const CHARS: &[u8] = b"abcdefghijklmnopqrstuvwxyz0123456789";
    (0..24).map(|_| CHARS[fastrand::usize(..CHARS.len())] as char).collect()
}

/// Humanizes `text`, retrying transient failures. `on_retry` is called with
/// the upcoming attempt number and the reason before each retry.
pub async fn humanize(
    client: &reqwest::Client,
    text: &str,
    options: &RewriteOptions,
    mut on_retry: impl FnMut(u32, &str),
) -> Result<Outcome, String> {
    let (protected, saved) = protect(text);
    let mut attempt = 1;
    loop {
        match call_api(client, &protected, options).await {
            Ok(output) => {
                let (restored, missing_segments) = restore(&output.text, &saved);
                return Ok(Outcome { text: restored, ai_score: output.ai_score, missing_segments });
            }
            Err(err) if err.retryable && attempt < MAX_ATTEMPTS => {
                attempt += 1;
                on_retry(attempt, &err.message);
                let backoff = 1500 * u64::from(attempt - 1) + fastrand::u64(..500);
                tokio::time::sleep(Duration::from_millis(backoff)).await;
            }
            Err(err) => return Err(err.message),
        }
    }
}

/// Request body: the parameters from humanize.py plus the rewrite options.
fn build_payload(text: &str, options: &RewriteOptions, session_id: &str) -> Value {
    let mut payload = json!({
        "alg": 0,
        "mode": options.mode,
        "style": options.tone,
        "isLogged": false,
        "ultra": 0,
        "isSample": false,
        "trialNumber": 0,
        "keywords": [],
        "test_limitNot": "true",
        "test_allUltra": null,
        "text": text,
        "sessionId": session_id,
    });
    // The API rejects `"writingLevel": null`; "Default" means leaving the key out.
    if let Some(level) = &options.writing_level {
        payload["writingLevel"] = json!(level);
    }
    payload
}

async fn call_api(client: &reqwest::Client, text: &str, options: &RewriteOptions) -> Result<ApiOutput, ApiError> {
    let payload = build_payload(text, options, &session_id());

    let response = client
        .post(API_ENDPOINT)
        .header(reqwest::header::ORIGIN, SERVICE_URL)
        .header(reqwest::header::REFERER, format!("{SERVICE_URL}/"))
        .header(reqwest::header::ACCEPT, "application/json")
        .json(&payload)
        .send()
        .await
        .map_err(network_error)?;

    let status = response.status().as_u16();
    let body = response.text().await.map_err(network_error)?;
    parse_response(status, &body)
}

fn parse_response(status: u16, body: &str) -> Result<ApiOutput, ApiError> {
    let data: Option<Value> = serde_json::from_str(body).ok();
    if let Some(err) = classify_error(status, data.as_ref(), body) {
        return Err(err);
    }
    let data = data.ok_or_else(|| ApiError::retryable("The service sent a response that could not be read."))?;
    let result = data.get("result").and_then(|r| r.get(0));
    let text = result.and_then(|r| r.get("text")).and_then(Value::as_str).unwrap_or_default();
    if text.trim().is_empty() {
        return Err(ApiError::retryable("The service returned an empty result."));
    }
    let ai_score = result
        .and_then(|r| r.pointer("/scores/average"))
        .and_then(Value::as_f64)
        .filter(|score| (0.0..=1.0).contains(score));
    Ok(ApiOutput { text: text.to_owned(), ai_score })
}

/// Maps the service's error responses (see the site's own client) to messages.
fn classify_error(status: u16, data: Option<&Value>, body: &str) -> Option<ApiError> {
    let field = |key: &str| data.and_then(|d| d.get(key));
    let code = field("error").and_then(Value::as_str).unwrap_or_default();
    let has_error = field("error").is_some_and(|e| !e.is_null() && e != &Value::Bool(false));
    let maintenance = field("type").and_then(Value::as_str) == Some("MAINTENANCE");
    if (200..300).contains(&status) && !has_error && !maintenance {
        return None;
    }
    let flagged_retryable = field("retryable").and_then(Value::as_bool).unwrap_or(false);

    let err = if maintenance {
        ApiError::fatal("humanizeai.pro is under maintenance. Please try again later.")
    } else if code == "PROCESS_CONTEXT_LENGTH_EXCEEDED" || code == "Too much words" || status == 413 || status == 422 {
        ApiError::fatal("The text is too long for the service. Try a shorter text or split it into parts.")
    } else if code == "Words quota this month is exceeded" || code == "Your subscription is not active" {
        ApiError::fatal("The service's word quota has been reached. Please try again later.")
    } else if matches!(code, "PROCESS_HUMANIZE_TIMEOUT" | "PROCESS_HUMANIZE_THROTTLED") || status == 429 || status == 504 {
        ApiError::retryable("The service is busy right now.")
    } else if matches!(code, "PROCESS_HUMANIZE_UNAVAILABLE" | "PROCESS_SERVICE_UNAVAILABLE") || status == 503 {
        ApiError::retryable("The service is temporarily unavailable.")
    } else if code == "captcha_required" || status == 403 {
        ApiError::fatal(
            "The service refused the request (HTTP 403). It may be asking for a captcha or blocking automated access right now.",
        )
    } else if status >= 500 {
        ApiError::retryable(format!("The service had an internal error (HTTP {status})."))
    } else {
        let detail = if code.is_empty() { snippet(body) } else { code.to_owned() };
        ApiError::fatal(format!("The service returned an error (HTTP {status}): {detail}"))
    };
    Some(ApiError { retryable: err.retryable || flagged_retryable, ..err })
}

fn snippet(body: &str) -> String {
    let flat: String = body.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut short: String = flat.chars().take(160).collect();
    if flat.chars().count() > 160 {
        short.push('…');
    }
    if short.is_empty() {
        "empty response".into()
    } else {
        short
    }
}

fn network_error(err: reqwest::Error) -> ApiError {
    if err.is_timeout() {
        return ApiError::retryable("The service took too long to respond.");
    }
    if err.is_connect() {
        return ApiError::retryable("Couldn't connect to humanizeai.pro. Check your internet connection.");
    }
    let mut cause: &dyn std::error::Error = &err;
    while let Some(source) = cause.source() {
        cause = source;
    }
    ApiError::retryable(format!("Network error while contacting humanizeai.pro: {cause}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protects_and_restores_code_and_waf_patterns() {
        let text = "Intro with `inline()` code.\n\n```rust\nfn main() {}\n```\n\n\
                    Use ${{ secrets.TOKEN }} and <EXPR_LIST> or <ival> here.\n\
                    %token NUM\n%%\nDone 100%{x}% end.\n";
        let (protected, saved) = protect(text);
        assert!(!protected.contains("fn main"));
        assert!(!protected.contains("${{"));
        assert!(!protected.contains("<EXPR_LIST>"));
        assert!(!protected.contains("<ival>"));
        assert!(!protected.contains("%token"));
        assert!(!protected.contains("%%"));
        assert!(!saved.is_empty());
        let (restored, missing) = restore(&protected, &saved);
        assert_eq!(restored, text);
        assert_eq!(missing, 0);
    }

    #[test]
    fn protects_indented_blocks() {
        let text = "Example:\n\n    let x = 1;\n    let y = 2;\n\nAfter.\n";
        let (protected, saved) = protect(text);
        assert_eq!(saved.len(), 1);
        assert!(protected.starts_with("Example:\n\nXYZPH0000ZYX"));
        assert_eq!(restore(&protected, &saved).0, text);
    }

    #[test]
    fn restores_nested_placeholders() {
        // The fenced block is replaced first; the indented line around it then
        // captures that placeholder inside a later one.
        let text = "Text\n    ```\n    code\n    ```\nmore\n";
        let (protected, saved) = protect(text);
        assert!(saved.len() >= 2, "expected nested placeholders, got {saved:?}");
        let (restored, missing) = restore(&protected, &saved);
        assert_eq!(restored, text);
        assert_eq!(missing, 0);
    }

    #[test]
    fn restore_tolerates_case_and_spacing_and_counts_missing() {
        let saved = vec!["`a`".to_string(), "`b`".to_string()];
        let (restored, missing) = restore("x xyzph0000zyx y", &saved);
        assert_eq!(restored, "x `a` y");
        assert_eq!(missing, 1);
        let (restored, _) = restore("XYZPH 0001 ZYX", &saved);
        assert_eq!(restored, "`b`");
    }

    #[test]
    fn parses_success_with_and_without_score() {
        let ok = parse_response(200, r#"{"result":[{"text":"Hello there."}],"request_ref":"x"}"#).unwrap();
        assert_eq!(ok.text, "Hello there.");
        assert_eq!(ok.ai_score, None);
        let scored = parse_response(200, r#"{"result":[{"text":"Hi","scores":{"average":0.12}}]}"#).unwrap();
        assert_eq!(scored.ai_score, Some(0.12));
    }

    #[test]
    fn classifies_errors() {
        let busy = parse_response(504, "").unwrap_err();
        assert!(busy.retryable);
        let too_long = parse_response(200, r#"{"error":"PROCESS_CONTEXT_LENGTH_EXCEEDED"}"#).unwrap_err();
        assert!(!too_long.retryable);
        assert!(too_long.message.contains("too long"));
        let blocked = parse_response(403, "<html>challenge</html>").unwrap_err();
        assert!(!blocked.retryable);
        let maintenance = parse_response(503, r#"{"type":"MAINTENANCE"}"#).unwrap_err();
        assert!(!maintenance.retryable);
        let empty = parse_response(200, r#"{"result":[{"text":"  "}]}"#).unwrap_err();
        assert!(empty.retryable);
        let custom = parse_response(400, r#"{"error":"Bad thing","retryable":true}"#).unwrap_err();
        assert!(custom.retryable);
        assert!(custom.message.contains("Bad thing"));
    }

    #[test]
    fn payload_carries_rewrite_options() {
        let defaults = build_payload("hi", &RewriteOptions::default(), "sid");
        assert_eq!(defaults["mode"], "bypass");
        assert_eq!(defaults["style"], "standard");
        assert!(defaults.get("writingLevel").is_none(), "Default writing level must leave the key out");
        assert_eq!(defaults["test_limitNot"], "true");

        let custom = RewriteOptions { mode: "balanced".into(), writing_level: Some("academic".into()), tone: "formal".into() };
        let payload = build_payload("hi", &custom, "sid");
        assert_eq!(payload["mode"], "balanced");
        assert_eq!(payload["writingLevel"], "academic");
        assert_eq!(payload["style"], "formal");
        assert_eq!(payload["text"], "hi");
    }

    #[test]
    fn sanitizes_rewrite_options() {
        let bad = RewriteOptions { mode: "max".into(), writing_level: Some(String::new()), tone: "free".into() };
        assert_eq!(bad.sanitized(), RewriteOptions::default());
        let good = RewriteOptions { mode: "quality".into(), writing_level: Some("simple".into()), tone: "shorten".into() };
        assert_eq!(good.clone().sanitized(), good);
    }

    #[test]
    fn counts_words() {
        assert_eq!(word_count("  one two\nthree\t four "), 4);
        assert_eq!(word_count(""), 0);
    }

    /// Hits the real service: `cargo test -- --ignored live_service`
    #[tokio::test]
    #[ignore]
    async fn live_service() {
        let client = build_client();
        let text = "Artificial intelligence has transformed many industries by automating routine tasks. \
                    Use the `humanize()` function to process text.";
        let outcome = humanize(&client, text, &RewriteOptions::default(), |attempt, reason| {
            eprintln!("retry {attempt}: {reason}")
        })
        .await
        .expect("service call");
        eprintln!("output: {}", outcome.text);
        assert!(!outcome.text.trim().is_empty());
        assert!(outcome.text.contains("`humanize()`"), "inline code should survive");
        assert_eq!(outcome.missing_segments, 0);
    }
}

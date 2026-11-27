// Pure parts of the Mac app, tested without a window: which pages the window may open, and
// what the menu-bar item says for a widget.json. No network, no Keychain here.
use serde::Deserialize;
use tauri::Url;

pub const SITE: &str = "https://jarvis-dashboard-bew.pages.dev/";
pub const SITE_HOST: &str = "jarvis-dashboard-bew.pages.dev";
/// Cloudflare Access login for the site (seen live on 27 Nov 2026, although docs/deploy.md says
/// Access was dropped). Allowed so the window can still log in if Access stays switched on.
pub const ACCESS_HOST: &str = "jarvis-dashboard-bew-pages.cloudflareaccess.com";

/// May the window go to this URL? Only our own site, the bundled start page, blank frames,
/// and downloads the site itself makes (blob: URLs from our origin). Everything else opens in
/// the default browser instead.
pub fn allowed(url: &Url) -> bool {
    match url.scheme() {
        "https" => matches!(url.host_str(), Some(SITE_HOST) | Some(ACCESS_HOST)) && url.port().is_none(),
        "tauri" => url.host_str() == Some("localhost"),
        "about" => matches!(url.path(), "blank" | "srcdoc"),
        "blob" => url.path().starts_with(SITE) || url.path() == SITE.trim_end_matches('/'),
        _ => false,
    }
}

/// Links that may be handed to the default browser (never file:, javascript: or app schemes).
pub fn external_ok(url: &Url) -> bool {
    matches!(url.scheme(), "https" | "http" | "mailto")
}

// ---- widget.json (only the fields the menu bar uses; unknown fields are ignored) ----

#[derive(Deserialize, Debug, Clone, Default)]
pub struct Widget {
    #[serde(default)]
    pub written: Option<String>,
    #[serde(default)]
    pub portfolio: Option<Portfolio>,
    #[serde(default)]
    pub blocks: Vec<Block>,
    #[serde(default)]
    pub todos: Vec<Todo>,
    #[serde(default)]
    pub health: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Portfolio {
    pub aud: Option<f64>,
    #[serde(default)]
    pub pct_today: Option<f64>,
    /// oldest price used (ISO time)
    #[serde(default)]
    pub as_of: Option<String>,
    #[serde(default)]
    pub stale: bool,
}

#[derive(Deserialize, Debug, Clone)]
pub struct Block {
    pub title: String,
    pub start: String,
    pub end: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub routine: bool,
}

#[derive(Deserialize, Debug, Clone)]
pub struct Todo {
    pub title: String,
    #[serde(default)]
    pub due: Option<String>,
}

/// Same limit as the iPhone widget's red: a file nobody has written for 6 hours is old.
pub const FILE_OLD_AFTER: i64 = 6 * 3600;

/// Is what the menu bar shows out of date? Either reads have failed for a while
/// (`reads_failing`) or the file itself was last written over 6 hours ago (writers stopped).
pub fn is_old(w: Option<&Widget>, now: i64, reads_failing: bool) -> bool {
    let written = w.and_then(|w| w.written.as_deref()).and_then(parse_iso);
    reads_failing || written.map(|t| now - t > FILE_OLD_AFTER).unwrap_or(true)
}

/// "Prices as of 3:05pm" (today) or "Prices as of Fri 4pm": the time of the oldest price used.
pub fn prices_line(w: &Widget, now: i64) -> Option<String> {
    let t = parse_iso(w.portfolio.as_ref()?.as_of.as_deref()?)?;
    let day = if perth_day(t) == perth_day(now) {
        String::new()
    } else {
        const DAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        format!("{} ", DAYS[(perth_day(t) + 4).rem_euclid(7) as usize])
    };
    Some(format!("Prices as of {day}{}", hm12(t)))
}

/// "A$1,512 ▲0.4%". No portfolio → "Jarvis". Old prices or an old file get "(old)":
/// a stale number is never shown as fresh.
pub fn tray_title(w: Option<&Widget>, old: bool) -> String {
    let Some(p) = w.and_then(|w| w.portfolio.as_ref()) else { return "Jarvis".into() };
    let Some(aud) = p.aud else { return "Jarvis".into() };
    let mut s = format!("A${}", thousands(aud.round() as i64));
    if let Some(pct) = p.pct_today {
        let arrow = if pct > 0.0 { "▲" } else if pct < 0.0 { "▼" } else { "" };
        s.push_str(&format!(" {arrow}{:.1}%", pct.abs()));
    }
    if p.stale || old {
        s.push_str(" (old)");
    }
    s
}

fn thousands(n: i64) -> String {
    let digits = n.abs().to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    if n < 0 { format!("-{out}") } else { out }
}

/// Seconds since 1970 for "2026-11-26T15:00:00+08:00", "…Z" or "….000Z". None if not a time.
pub fn parse_iso(s: &str) -> Option<i64> {
    let b = s.as_bytes();
    if b.len() < 16 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' || b[13] != b':' {
        return None;
    }
    let num = |a: usize, z: usize| s.get(a..z)?.parse::<i64>().ok();
    let (y, mo, d, h, mi) = (num(0, 4)?, num(5, 7)?, num(8, 10)?, num(11, 13)?, num(14, 16)?);
    let mut i = 16;
    let mut sec = 0;
    if b.get(16) == Some(&b':') {
        sec = num(17, 19)?;
        i = 19;
        if b.get(19) == Some(&b'.') {
            i = 20;
            while i < b.len() && b[i].is_ascii_digit() {
                i += 1;
            }
        }
    }
    let off = match s.get(i..)? {
        "Z" => 0,
        t if t.len() == 6 && (t.starts_with('+') || t.starts_with('-')) => {
            let m = t[1..3].parse::<i64>().ok()? * 3600 + t[4..6].parse::<i64>().ok()? * 60;
            if t.starts_with('-') { -m } else { m }
        }
        _ => return None,
    };
    Some(days_from_civil(y, mo, d) * 86_400 + h * 3600 + mi * 60 + sec - off)
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

const PERTH: i64 = 8 * 3600;

/// "3pm", "7:45am" in Perth time.
pub fn hm12(t: i64) -> String {
    let m = (t + PERTH).rem_euclid(86_400) / 60;
    let (h, mi) = (m / 60, m % 60);
    let h12 = if h % 12 == 0 { 12 } else { h % 12 };
    let ap = if h < 12 { "am" } else { "pm" };
    if mi == 0 { format!("{h12}{ap}") } else { format!("{h12}:{mi:02}{ap}") }
}

fn perth_day(t: i64) -> i64 {
    (t + PERTH).div_euclid(86_400)
}

/// The menu's "Now" and "Next" lines, worked out from the blocks at `now` (the file's own
/// now/next were right only when it was written).
pub fn now_next(w: &Widget, now: i64) -> (String, String) {
    let times: Vec<(i64, i64, &Block)> = w
        .blocks
        .iter()
        .filter_map(|b| Some((parse_iso(&b.start)?, parse_iso(&b.end)?, b)))
        .collect();
    let cur = times.iter().filter(|(s, e, _)| *s <= now && now < *e).min_by_key(|(_, e, _)| *e);
    let nxt = times
        .iter()
        .filter(|(s, _, b)| *s > now && !(b.routine && b.category == "Rest"))
        .min_by_key(|(s, _, _)| *s);
    let now_line = match cur {
        Some((_, e, b)) => format!("Now: {} until {}", b.title, hm12(*e)),
        None => "Now: free".into(),
    };
    let next_line = match nxt {
        Some((s, _, b)) => {
            let day = if perth_day(*s) == perth_day(now) { "" } else { "tomorrow " };
            format!("Next: {} {day}{}", b.title, hm12(*s))
        }
        None => "Next: nothing planned".into(),
    };
    (now_line, next_line)
}

pub const PARTS: [(&str, &str); 8] = [
    ("news", "News"),
    ("map", "Map"),
    ("prices", "Prices"),
    ("alerts", "Alerts"),
    ("reminders", "Reminders"),
    ("summaries", "Summaries"),
    ("jarvis", "Jarvis"),
    ("requests", "Requests"),
];

/// Shape + word for each status (never colour alone; the menu has no colour anyway).
pub fn glyph(status: &str) -> (&'static str, &'static str) {
    match status {
        "ok" => ("●", "ok"),
        "warn" => ("◐", "late"),
        "bad" => ("✕", "stopped"),
        _ => ("○", "not set up yet"),
    }
}

/// One line per part ("● News: ok · Updated 2h ago") plus a heading ("Status: all ok").
pub fn status_lines(w: &Widget) -> (String, Vec<String>) {
    let Some(h) = w.health.as_ref() else {
        return ("Status: no data yet".into(), vec![]);
    };
    let mut late = 0;
    let mut stopped = 0;
    let lines = PARTS
        .iter()
        .map(|(k, name)| {
            let item = h.get(*k);
            let status = item.and_then(|i| i.get("status")).and_then(|s| s.as_str()).unwrap_or("off");
            let label = item.and_then(|i| i.get("label")).and_then(|s| s.as_str()).unwrap_or("");
            match status {
                "warn" => late += 1,
                "bad" => stopped += 1,
                _ => {}
            }
            let (g, word) = glyph(status);
            let label = one_line(label, 70);
            if label.is_empty() { format!("{g} {name}: {word}") } else { format!("{g} {name}: {word} · {label}") }
        })
        .collect();
    let head = match (stopped, late) {
        (0, 0) => "Status: all working".to_string(),
        (0, l) => format!("Status: {l} late"),
        (s, 0) => format!("Status: {s} stopped"),
        (s, l) => format!("Status: {s} stopped, {l} late"),
    };
    (head, lines)
}

/// Menu text is plain and one line: no control characters, capped.
pub fn one_line(s: &str, max: usize) -> String {
    let t: String = s.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() > max { format!("{}…", t.chars().take(max - 1).collect::<String>()) } else { t }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn navigation_allow_list() {
        assert!(allowed(&u("https://jarvis-dashboard-bew.pages.dev/")));
        assert!(allowed(&u("https://jarvis-dashboard-bew.pages.dev/#/todo")));
        assert!(allowed(&u("tauri://localhost/index.html")));
        assert!(allowed(&u("about:blank")));
        assert!(allowed(&u("blob:https://jarvis-dashboard-bew.pages.dev/5d1c-11")));
        assert!(allowed(&u("https://jarvis-dashboard-bew-pages.cloudflareaccess.com/cdn-cgi/access/login/x")));
        assert!(!allowed(&u("https://evil.cloudflareaccess.com/")));
        // look-alikes and everything else go to the browser (or nowhere)
        assert!(!allowed(&u("https://jarvis-dashboard-bew.pages.dev.evil.com/")));
        assert!(!allowed(&u("https://evil.com/?jarvis-dashboard-bew.pages.dev")));
        assert!(!allowed(&u("http://jarvis-dashboard-bew.pages.dev/")));
        assert!(!allowed(&u("https://jarvis-dashboard-bew.pages.dev:8443/")));
        assert!(!allowed(&u("https://preview.jarvis-dashboard-bew.pages.dev/")));
        assert!(!allowed(&u("https://www.bbc.co.uk/news")));
        assert!(!allowed(&u("file:///etc/passwd")));
        assert!(!allowed(&u("blob:https://evil.com/1")));
        assert!(!allowed(&u("tauri://evil/")));
        assert!(external_ok(&u("https://www.bbc.co.uk/news")));
        assert!(!external_ok(&u("file:///etc/passwd")));
        assert!(!external_ok(&u("javascript:alert(1)")));
    }

    #[test]
    fn title_from_portfolio() {
        let w: Widget = serde_json::from_str(r#"{"portfolio":{"aud":1512.4,"usd":993.63,"pctToday":0.43,"asOf":"x","stale":false}}"#).unwrap();
        assert_eq!(tray_title(Some(&w), false), "A$1,512 ▲0.4%");
        assert_eq!(tray_title(Some(&w), true), "A$1,512 ▲0.4% (old)");
        let down: Widget = serde_json::from_str(r#"{"portfolio":{"aud":1234567.6,"usd":null,"pctToday":-1.26,"asOf":"x","stale":true}}"#).unwrap();
        assert_eq!(tray_title(Some(&down), false), "A$1,234,568 ▼1.3% (old)");
        let none: Widget = serde_json::from_str(r#"{"portfolio":null}"#).unwrap();
        assert_eq!(tray_title(Some(&none), false), "Jarvis");
        assert_eq!(tray_title(None, false), "Jarvis");
    }

    #[test]
    fn old_file_and_price_time() {
        let now = parse_iso("2026-11-30T10:00:00+08:00").unwrap();
        let fresh: Widget = serde_json::from_str(r#"{"written":"2026-11-30T09:30:00+08:00","portfolio":{"aud":1,"pctToday":0,"asOf":"2026-11-28T05:00:00Z","stale":false}}"#).unwrap();
        assert!(!is_old(Some(&fresh), now, false));
        assert!(is_old(Some(&fresh), now, true));
        let weekend: Widget = serde_json::from_str(r#"{"written":"2026-11-28T09:30:00+08:00"}"#).unwrap();
        assert!(is_old(Some(&weekend), now, false));
        assert!(is_old(None, now, false));
        // 2026-11-28T05:00Z is Sat 1pm in Perth
        assert_eq!(prices_line(&fresh, now).as_deref(), Some("Prices as of Sat 1pm"));
        let today: Widget = serde_json::from_str(r#"{"portfolio":{"aud":1,"asOf":"2026-11-30T01:05:00Z"}}"#).unwrap();
        assert_eq!(prices_line(&today, now).as_deref(), Some("Prices as of 9:05am"));
    }

    #[test]
    fn iso_times() {
        assert_eq!(parse_iso("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_iso("2026-11-26T14:00:00+08:00"), parse_iso("2026-11-26T06:00:00.000Z"));
        assert_eq!(parse_iso("2026-11-26T06:00Z"), parse_iso("2026-11-26T06:00:00Z"));
        assert_eq!(parse_iso("nope"), None);
        assert_eq!(hm12(parse_iso("2026-11-26T15:00:00+08:00").unwrap()), "3pm");
        assert_eq!(hm12(parse_iso("2026-11-26T07:45:00+08:00").unwrap()), "7:45am");
        assert_eq!(hm12(parse_iso("2026-11-26T00:05:00+08:00").unwrap()), "12:05am");
    }

    #[test]
    fn now_and_next_across_midnight() {
        let w: Widget = serde_json::from_str(
            r#"{"blocks":[
              {"title":"Study","start":"2026-11-26T13:30:00+08:00","end":"2026-11-26T15:00:00+08:00","category":"Study","routine":false},
              {"title":"Sleep","start":"2026-11-26T22:00:00+08:00","end":"2026-11-27T07:45:00+08:00","category":"Rest","routine":true},
              {"title":"Gym","start":"2026-11-27T08:00:00+08:00","end":"2026-11-27T09:00:00+08:00","category":"Health","routine":false}
            ]}"#,
        )
        .unwrap();
        let t = parse_iso("2026-11-26T14:00:00+08:00").unwrap();
        assert_eq!(now_next(&w, t), ("Now: Study until 3pm".into(), "Next: Gym tomorrow 8am".into()));
        let late = parse_iso("2026-11-26T23:00:00+08:00").unwrap();
        assert_eq!(now_next(&w, late).0, "Now: Sleep until 7:45am");
    }

    #[test]
    fn status_words_and_hostile_text() {
        let w: Widget = serde_json::from_str(
            r#"{"health":{"news":{"status":"ok","label":"Updated\n2 h ago"},"map":{"status":"warn","label":"Late"},"prices":{"status":"bad","label":"x"}}}"#,
        )
        .unwrap();
        let (head, lines) = status_lines(&w);
        assert_eq!(head, "Status: 1 stopped, 1 late");
        assert_eq!(lines.len(), 8);
        assert_eq!(lines[0], "● News: ok · Updated 2 h ago");
        assert_eq!(lines[3], "○ Alerts: not set up yet");
        assert_eq!(one_line("a\nb\tc  d", 40), "a b c d");
        assert_eq!(one_line(&"x".repeat(50), 10).chars().count(), 10);
    }
}

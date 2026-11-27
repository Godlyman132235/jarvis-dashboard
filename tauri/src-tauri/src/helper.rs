// The price helper: a small Node process (tauri/proxy/server.mjs, bundled into the app's
// resources as proxy/jarvis-proxy.mjs) that answers the app's /api/* calls on 127.0.0.1:47321
// with the same code the website uses. Started with the app; its stdin stays connected to the
// app, so it exits by itself when the app quits or crashes. Node comes from this Mac (found
// when `npm run mac:install` builds the app, else the usual Homebrew places).
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

/// Where Node may be, best first: the one used for the build, then Homebrew (Apple silicon, Intel).
pub fn node_candidates(build_time: Option<&str>) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(p) = build_time.map(str::trim).filter(|p| p.starts_with('/')) {
        out.push(PathBuf::from(p));
    }
    for p in ["/opt/homebrew/bin/node", "/usr/local/bin/node"] {
        if !out.iter().any(|q| q == Path::new(p)) {
            out.push(PathBuf::from(p));
        }
    }
    out
}

pub fn find_node() -> Option<PathBuf> {
    node_candidates(option_env!("JARVIS_NODE")).into_iter().find(|p| p.is_file())
}

/// Start the helper. Err is a plain-English reason for the menu bar.
pub fn start(script: &Path) -> Result<Child, String> {
    if !script.is_file() {
        return Err("price helper missing from the app: rebuild with npm run mac:install".into());
    }
    let node = find_node().ok_or("prices need Node on this Mac (not found): install Node, then rebuild")?;
    Command::new(node)
        .arg(script)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::inherit())
        .spawn()
        .map_err(|_| "the price helper could not start".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_time_node_first_then_homebrew() {
        let c = node_candidates(Some("/Users/x/.nvm/versions/node/v24.1.0/bin/node\n"));
        assert_eq!(c[0], PathBuf::from("/Users/x/.nvm/versions/node/v24.1.0/bin/node"));
        assert_eq!(c[1..], [PathBuf::from("/opt/homebrew/bin/node"), PathBuf::from("/usr/local/bin/node")]);
        // no duplicates; a relative or empty value is ignored
        assert_eq!(node_candidates(Some("/opt/homebrew/bin/node")).len(), 2);
        assert_eq!(node_candidates(Some("node")).len(), 2);
        assert_eq!(node_candidates(Some("")).len(), 2);
        assert_eq!(node_candidates(None).len(), 2);
    }

    #[test]
    fn missing_script_is_a_plain_reason() {
        let e = start(Path::new("/nonexistent/jarvis-proxy.mjs")).unwrap_err();
        assert!(e.contains("mac:install"));
    }
}

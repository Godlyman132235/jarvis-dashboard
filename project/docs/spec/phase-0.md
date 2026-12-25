# Phase 0 — Set-up

**Goal:** scaffolding only. No app features.

1. Repo `jarvis-dashboard` (private): folders `app/`, `worker/`, `mcp/`, `jobs/`,
   `tauri/`, `docs/`.
2. `CLAUDE.md` at the repo root (done).
3. Split note 08 Part B into `docs/spec/00-core.md` + `docs/spec/phase-0..9.md` (done).
4. Repo `jarvis-data` (private) with the B3 file skeleton: empty arrays `[]` / objects
   `{}`, real folder names, nothing invented.
5. JSON Schemas for every B3 file + validator tests, so a malformed data file fails
   loudly. Runs with `npm test`.
6. Cloudflare Pages deploy of a plain "hello" page, behind a free password lock
   (Pages Function middleware; secrets `SITE_PASSWORD` + `SESSION_KEY`; long-lived secure
   cookie). Cloudflare Access was dropped on 24 Nov 2026: Zero Trust needs a card.

**Secrets:** the `jarvis-data` fine-grained token goes in the macOS Keychain, never in a
repo, never in the vault.

**Checks (Sahaj):**
- [ ] hello page opens on Mac and iPhone after typing the password once per device
- [ ] blocked in a private window without the password

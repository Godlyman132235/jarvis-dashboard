Source: https://github.com/cloudflare/skills (skills/workers-best-practices), official Cloudflare repository.
Licence: Apache-2.0 (LICENSE). Downloaded 26 Nov 2026, unmodified.
Vetted 26 Nov 2026: no scripts, no credential reads, no uploads. references/skill-feedback.md only describes opening a public GitHub issue after asking the user and showing the exact text; never do it without Sahaj's yes, and never include account IDs, tokens or webhook URLs.
Used for: Phase 7 reminders timer (worker-cron/): Cloudflare cron triggers, secrets, KV, CPU limits. Check current docs with the cloudflare-docs MCP first.

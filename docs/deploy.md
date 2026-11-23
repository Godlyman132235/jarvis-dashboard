# Deploy

**Live:** https://jarvis-dashboard-bew.pages.dev (Cloudflare Pages project `jarvis-dashboard`,
production branch `main`). Account: camposv12026@gmail.com, id `0a8abba46c6aac6d317f53063418748e`.

```
npx wrangler pages deploy app --project-name=jarvis-dashboard --branch=main
```

Phase 1 builds with Vite, so the folder becomes `app/dist` — update `wrangler.toml`
(`pages_build_output_dir`) and the command together.

Notes for future sessions:
- Cloudflare folded Pages into Workers. `wrangler pages ...` now works directly against
  this project; **do not pass `--force`** (it was needed once, to create the project).
- Staying on Pages, not Workers static assets, because Cloudflare Access can protect a
  `.pages.dev` hostname for free. It cannot protect `workers.dev` without a custom domain,
  and the email-only lock is a Phase 0 requirement.
- Login is handled by Cloudflare Access (One-time PIN to Sahaj's email), set up in the
  Zero Trust dashboard. No passwords in the app, ever.

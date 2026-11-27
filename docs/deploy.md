# Deploy

**Live:** https://jarvis-dashboard-bew.pages.dev (Cloudflare Pages project `jarvis-dashboard`,
production branch `main`). Account: your Cloudflare account (email and account id are kept out of the repo; see the Cloudflare dashboard).

```
npx wrangler pages deploy --branch=main   # run from the repo root so functions/ is included
```

Phase 1 builds with Vite, so the folder becomes `app/dist` — update `wrangler.toml`
(`pages_build_output_dir`) and the command together.

Notes for future sessions:
- Cloudflare folded Pages into Workers. `wrangler pages ...` now works directly against
  this project; **do not pass `--force`** (it was needed once, to create the project).
- **Site lock = `functions/_middleware.js`** (free). Not Cloudflare Access: Zero Trust needs a card.
  Secrets (production): `SITE_PASSWORD` (Sahaj sets it), `SESSION_KEY` (random, set by Claude, never shown).
  Change either → every device is logged out. Missing either → site returns 503 (fails shut).
  Secrets only apply to deployments made **after** they're set, so redeploy after changing one.
  Log out a device: visit `/__logout`. Wrong passwords wait 1.5 s (slows guessing).
- Run deploys from the repo root (`functions/` must be next to `wrangler.toml`). `compatibility_date`
  in wrangler.toml is required: without it the Functions upload fails with "No such module node:stream".
- Phase 1 PWA: the installed iPhone app has its own cookie jar, so unlock once inside it too.
  The web manifest needs `<link rel="manifest" crossorigin="use-credentials">` or it can't load past the lock.
- Jarvis still never handles passwords (B1.7); this lock is for Sahaj only.

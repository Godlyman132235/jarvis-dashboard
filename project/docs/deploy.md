# Deploy (Vercel Hobby)

**Live:** `https://jarvis-dashboard-1389.vercel.app/`. The code already uses this live
address (Mac app summary test, iPhone widget, docs).
Hosting moved from Cloudflare Pages to **Vercel Hobby** on 27 Nov 2026: free, no card, no
paid features. Vercel builds and publishes by itself every time `main` changes on GitHub.

## Set it up (Sahaj, once, about 10 minutes)

Do these after the pull request "Move hosting to Vercel" is **merged** into `main`. Vercel
publishes `main`, and before the merge `main` has no app in it yet.

1. Go to https://vercel.com/signup and click **Continue with GitHub**. If asked, choose
   **Hobby** ("I'm working on personal projects") and type your name. You should **not** be
   asked for a card; if you are, stop and tell Claude.
2. On your Vercel dashboard click **Add New…** → **Project**.
3. Under **Import Git Repository**, find **jarvis-dashboard** and click **Import**.
   - If it isn't listed: click **Adjust GitHub App Permissions** → **Only select
     repositories** → pick **jarvis-dashboard** → **Save**, then come back and click
     **Import**.
4. On **Configure Project** leave these as they are: **Framework Preset** (Other), **Root
   Directory** (`./`), **Build and Output Settings**. The repo's `vercel.json` sets them.
5. Open **Environment Variables** on the same page and add two. Claude never needs to see
   them, so don't paste them into Claude.
   - **Name** `SITE_PASSWORD`, **Value**: your Jarvis password (the same one as before, or a
     new one). Click **Add**.
   - **Name** `SESSION_KEY`, **Value**: a long random key. Make one without it showing on
     screen: in Claude Code type `! openssl rand -hex 32 | pbcopy`. Nothing appears; the key
     is now copied. Click in the Value box and press **Cmd+V**. Click **Add**.
   - If there is a **Sensitive** switch, turn it on for both (Vercel then never shows the
     value again).
6. Click **Deploy**. Wait 1–2 minutes until you see **Congratulations!**
7. Click **Continue to Dashboard**. Under **Domains** you'll see your address, ending in
   `.vercel.app` (Jarvis: `https://jarvis-dashboard-1389.vercel.app`). It isn't secret;
   the iPhone widget and the docs already use it.
8. Open the address in Safari. You should see the dark **Jarvis. Locked** page. Type your
   password and click **Unlock**. Your Jarvis home appears, and this device is remembered
   for 400 days.

If something is wrong:
- **"Locked: password not set up yet."** One of the two variables is missing. Go to Project →
  **Settings** → **Environment Variables** and add it. Then go to **Deployments**, click
  **…** next to the newest one, choose **Redeploy** and confirm. Variables only reach
  deployments made after they were saved.
- **The build failed.** Open the failed deployment and copy the last red lines to Claude.
  They contain no secrets.

## Every day
Nothing to do. Merging into `main` publishes a new version within a couple of minutes.

## Later (optional)
- **Remove the old Cloudflare site** once Vercel works. Go to dash.cloudflare.com →
  **Workers & Pages** → **jarvis-dashboard** → **Settings** → **Delete**. Then go to
  **Zero Trust** → **Access** → **Applications** and delete **jarvis-dashboard** if it is
  there. The old `pages.dev` address then stops answering.
- **Log out a device:** visit `/__logout` on your address. Changing `SITE_PASSWORD` or
  `SESSION_KEY` (then **Redeploy**) logs out every device.

## Notes for Claude
- `vercel.json`:
  - Installs and builds `app/` and serves `app/dist`. `framework: null` stops Vercel guessing.
  - Rewrites `/api/:path*` to `/api/price?route=:path*`, so the app's `/api/fx`,
    `/api/quotes`, `/api/map/live` and other calls stay the same.
  - A catch-all rewrite sends every other path to `index.html` (single-page app).
  - Its `headers` carry the CSP and security headers (formerly `app/public/_headers`).
- `middleware.js` (Vercel Routing Middleware, Node runtime, every path) runs the lock in
  `api/_lib/lock.js`. It uses the same password check (HMAC, constant time), the same
  `__Host-jarvis` cookie (HMAC-signed, 400 days, renewed monthly), the same 1.5 s wait after
  a wrong password and `/__logout`, and it fails shut (503) without the variables.
  - To let a request through it returns `x-middleware-next: 1`, which is what
    `@vercel/functions`' `next()` sends, so no extra package is needed.
  - Verify on the first deploy that the renewal `Set-Cookie` arrives.
- `api/price.js` (Node function, `maxDuration` 30 s in `vercel.json`) runs the same proxy code
  that `npm run dev` and jarvis-mcp use (`api/_lib/proxy.js`; the market-data-integrity
  rules live there).
  - 200 answers get `Vercel-CDN-Cache-Control` with the answer's own max-age. The middleware
    runs before Vercel's cache, so nothing is served unlocked.
- `api/chat.js` (J05, `maxDuration` 300 s, streams) is the chat's online AI for when the Mac is off. It needs the
  variable `OPENROUTER_API_KEY`; without it the chat says so. It checks the lock itself as well and accepts only the
  page's own requests. Free models only (IDs ending in `:free`, price ceiling 0); it pays only for a request that
  carries his tap: one request, with a ceiling on price and length. What may be sent: `api/_lib/chatPrivacy.js`.
- Files in `api/_lib/` start with `_`, so Vercel doesn't turn them into functions.
- Hobby limits that matter:
  - Function responses: 4.5 MB at most. The House disclosure ZIP passes through
    `/api/house/fd`, so watch it.
  - Crons run at most once a day. Phase 7's 5-minute reminders can't run on Vercel for free
    (see `phase-7.md`).
  - Personal, non-commercial use only.
- Preview deployments (pull requests) sit behind Vercel's own login by default (Standard
  Deployment Protection). Leave that on.
- GitHub Actions jobs (news, map) don't use Vercel. They still need the `JARVIS_GITHUB_TOKEN`
  Actions secret: `! npm run token:actions` copies it from the Mac Keychain (docs/mac-app.md
  step 3; refuses to save an empty value).
- Jarvis never handles passwords (B1.7). The lock is for Sahaj only, and the values live only
  in Vercel.

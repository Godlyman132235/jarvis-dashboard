# Reminders on Discord (the 5-minute timer)

What you get: a ping in your Discord **#reminders** channel 5 minutes before a block starts,
when a to-do reaches its reminder time (its due time, or the time you picked, like 5 pm for
"Laundry" due today), and at each habit's own time a message listing the habits you have not
ticked yet. You can also pick **Repeat until I tick it**: the ping comes again every 15, 30
or 60 minutes (only in free time, at most 12 a day, same day) until you tick it in Jarvis. Before
every ping the timer checks your to-dos and habits again, so a ticked one stops at once. Quiet hours are respected (sleep, school, Muay Thai, work). **Pause all pings** is
in Settings → Alerts.

The ping is sent by a small free program that runs on Cloudflare every 5 minutes (a "Worker").
It costs nothing and needs no card. You set it up once, about 15 minutes.

Research only. Not financial advice.

## Before you start

You need three things. Do a, b and c first; keep each one open in its own tab.

a. **A free Cloudflare account.** In Safari open **dash.cloudflare.com/sign-up**, type your
   email and a new password, click **Sign up**, then open the email Cloudflare sends and click
   the link to verify. You will see the Cloudflare dashboard. If it asks for a card or a
   plan, choose **Free** or skip.

b. **The Discord webhook address for #reminders.** In Discord: right-click the **#reminders**
   channel → **Edit Channel** → **Integrations** → **Webhooks**. Click your webhook (or **New
   Webhook**), then **Copy Webhook URL**. (GitHub cannot show you the copy it holds, so copy it
   again from Discord. It is a password: never paste it into a chat or the repo.)

c. **A read-only GitHub token** (the timer may look at jarvis-data, never change it).
   1. In Safari open **github.com** → your photo (top right) → **Settings** → **Developer
      settings** (bottom of the left list) → **Personal access tokens** → **Fine-grained
      tokens** → **Generate new token**.
   2. Name: `jarvis-reminders-read`. Expiration: **1 year**. Repository access: **Only select
      repositories** → **jarvis-data**. Permissions → Repository permissions → **Contents** →
      **Read-only**. Click **Generate token**, then the copy button next to it
      (it starts with `github_pat_`).
   3. Add a to-do "Renew reminders token" for 11 months from today.

## Steps

1. **Install the timer's tools.** In Claude Code type:
   ```
   ! cd ~/Developer/jarvis-dashboard/worker-cron && npm install
   ```
   You should see a line like `added … packages`. Nothing else is needed.

2. **Log in to Cloudflare.**
   ```
   ! cd ~/Developer/jarvis-dashboard/worker-cron && npx wrangler login
   ```
   Safari opens a Cloudflare page. Click **Allow**. Back in Claude Code you should see
   **Successfully logged in**.

3. **Send the timer to Cloudflare.**
   ```
   ! cd ~/Developer/jarvis-dashboard/worker-cron && npx wrangler deploy
   ```
   - If it asks to create the storage the timer needs (called **REMINDERS_KV**), answer **y**.
     That is where it remembers what it already sent.
   - If it asks you to choose a **workers.dev subdomain**, type a short name such as
     `sahaj-jarvis` and press Return.
   - You should see **Deployed jarvis-reminders** and an address like
     `https://jarvis-reminders.sahaj-jarvis.workers.dev`. Write that address down.
   - Until you add the two secrets in the next steps, the timer runs but cannot send anything.

4. **Give it the Discord address.**
   ```
   ! cd ~/Developer/jarvis-dashboard/worker-cron && npx wrangler secret put DISCORD_WEBHOOK_URL_2
   ```
   When it asks for the value, paste the address from b and press Return (nothing shows while
   you paste: that is normal). You should see **Success! Uploaded secret DISCORD_WEBHOOK_URL_2**.
   The name ends in `_2` (underscore two) on purpose.

5. **Give it the read-only GitHub token.**
   ```
   ! cd ~/Developer/jarvis-dashboard/worker-cron && npx wrangler secret put JARVIS_READ_TOKEN
   ```
   Paste the token from c, press Return. You should see **Success! Uploaded secret
   JARVIS_READ_TOKEN**.

6. **Check it is alive.** In Safari open the address from step 3 with `/health` on the end, for
   example `https://jarvis-reminders.sahaj-jarvis.workers.dev/health`. You should see
   `{"lastRun":null}`. Wait 5 minutes and reload: you should now see a date and time, like
   `{"lastRun":"2026-12-01T07:55:00.000Z"}` (that is UTC; Perth is 8 hours ahead).
   That page shows nothing private, only when the timer last ran.

7. **Tell the app where it is.** In Jarvis open **Settings → Alerts**. Under **Last runs**, paste
   the `/health` address into **Reminders timer address** and click **Save address**. Next to
   **Reminders timer** you should see a time like `7:55am AWST`. Open **Settings → Status**:
   **Reminders** should show a green dot. (If the app was open on the website, the website
   needs its next update before it may read this address; the Mac app and a fresh deploy have it.)

## Check it works

- [ ] Make a block that starts 10 minutes from now, outside your quiet hours, on the Schedule
      page. 5 minutes later you should get a Discord ping in **#reminders**: "Study starts at
      16:00 (in 5 min)". A routine block (sleep, school, Muay Thai, work) never pings.
- [ ] Make a to-do due today with a time 10 minutes from now. You should get a ping at that time.
      If it falls in a quiet time, it arrives when quiet ends, saying "(was due 10:00)".
- [ ] At each habit's own time you get one message listing only the habits for that time you have
      not ticked. Tick one, wait a minute, and it is left out.
- [ ] Laundry test: New task "Laundry", due **Today**, reminder **5 pm**, repeat **30 min**.
      At 17:00 Perth: "⏰ Laundry, not done yet (due today)". At 17:30: "still not done (reminder 2)".
      Tick Laundry in Jarvis: the 18:00 ping does not come.
- [ ] In **Settings → Alerts** click **Pause for 1 hour**. Make another block that starts soon:
      no ping. Click **Resume**.
- [ ] Turn the timer off to see the warning (see below). After 15 minutes **Settings → Status →
      Reminders** should say **Reminders timer stopped**. Turn it back on the same way.

## If something is wrong

- **Status says "Reminders timer stopped".** The timer has not checked in for 15 minutes. In
  Safari open **dash.cloudflare.com** → **Workers & Pages** → **jarvis-reminders**. Check it is
  there and **Triggers** shows `*/5 * * * *`. If you deleted it, redo step 3. If the read-only
  GitHub token expired or was removed, make a new one (c) and redo step 5.
- **Pings stopped but Status is green.** The Discord webhook may have been deleted. Make a new
  one (b) and redo step 4.
- **Turn the timer off on purpose.** In the same Cloudflare page open **Settings → Triggers**
  and remove the cron trigger, or run `! cd ~/Developer/jarvis-dashboard/worker-cron && npx wrangler delete`.
  Status will warn within 15 minutes. That is how you know the warning works.
- **Update the timer after the code changes.** Run step 3 again. Your secrets stay.

## Breaking news channel (added 18 Dec 2026, about 3 minutes)
Breaking news (India, Australia, USA) goes to its own channel so it never buries price alerts.
1. In Discord, in your server, click **+** next to "Text channels", name it `breaking-news`, click **Create Channel**.
2. Hover the new channel, click the **gear** (Edit Channel) → **Integrations** → **Webhooks** → **New Webhook**.
3. Click the new webhook, then **Copy Webhook URL**. Treat it like a password: never paste it in a chat.
4. On GitHub open `jarvis-dashboard` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
5. Name: `DISCORD_WEBHOOK_URL_NEWS`. Secret: paste the address. Click **Add secret**.
6. Done. The next news run (every 2 hours, 06:07–22:07 Perth) starts checking. The very first run only
   remembers what is already in the news, so the first ping comes at the run after that, when something new
   is covered by 3 or more outlets. Switch it off or pick countries in Jarvis → Settings → Alerts → Breaking news.

## For the builder (not needed to set up)

- The timer reads **only** `reminders/queue.json` (the next 48 hours, about a few KB). The app, Jarvis
  (after every block, to-do or habit change) and the news job (every run) rebuild it with
  `planReminders()`. When a to-do or habit ping is due it also reads `todos/items.json` /
  `habits/log.json` once, so nothing already ticked is sent.
- Speed check: parsing `blocks.json` + `todos/items.json` takes about
  0.5 ms for 500 + 300 items, 1.7 ms for 2,000 + 1,000, and 5.4 ms for 5,000 + 3,000 (3 MB) on
  this Mac. Planning the 48 hours from those takes about another 5 ms, and big files need extra
  reads, so the timer keeps using the small queue file (the free plan allows 10 ms CPU).
- Limits used on the free plan: 1 GitHub read per run (+1 or 2 only when a to-do/habit ping is
  due), 1 Discord post, 3 KV operations per run (about 290 KV writes a day of 1,000 allowed).
  Code: `worker-cron/src/run.ts`, `app/src/lib/reminders.ts`, `app/src/lib/remindersend.ts`.
  ("Reply done" was removed on 7 Dec 2026: the timer never reads Discord and never writes to GitHub.)

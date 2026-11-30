# Reminders on Discord (the 5-minute timer)

What you get: a ping in your Discord **#reminders** channel 5 minutes before a block starts,
when a to-do reaches its reminder time (its due time, or the time you picked, like 5 pm for
"Laundry" due today), and at each habit's own time a message listing the habits you have not
ticked yet. You can also pick **Repeat until I reply done**: the ping comes again every 15, 30
or 60 minutes (only in free time, at most 12 a day) until you tick it in the app, or reply
**done** under the ping in Discord (see "Reply done to tick" below). Quiet hours are respected (sleep, school, Muay Thai, work). **Pause all pings** is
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

## Reply done to tick (optional, about 10 minutes)

This lets you reply **done** under a reminder in Discord to tick that to-do or habit, and stops
its repeats. It needs a small free Discord "bot" that can only *read* #reminders, and a second
GitHub token that may *change* jarvis-data (only to tick what you replied to).

1. **Make the bot.** In Safari open **discord.com/developers/applications** and log in. Click
   **New Application**, name it `Jarvis reminders`, tick the box, click **Create**.
2. **Turn on reading.** In the left list click **Bot**. Scroll to **Privileged Gateway
   Intents** and turn on **Message Content Intent**. Turn **off** **Public Bot** (so nobody else
   can add it). Click **Save Changes**. You should see a green "All your edits have been
   carefully recorded".
3. **Copy its token.** On the same **Bot** page click **Reset Token** → **Yes, do it!** →
   **Copy**. It is a password: don't paste it anywhere except step 6.
4. **Add it to your server.** In the left list click **OAuth2** → **URL Generator**. Under
   **Scopes** tick **bot**. Under **Bot Permissions** tick only **View Channels** and **Read
   Message History**. Copy the **Generated URL** at the bottom, open it in a new Safari tab,
   pick your server, click **Authorize**. You should see "Jarvis reminders" in the server's
   member list. If **#reminders** is a private channel: right-click it → **Edit Channel** →
   **Permissions** → **Add members or roles** → pick **Jarvis reminders** → **Done**.
5. **Make the write token.** Same as "Before you start" c, but name it
   `jarvis-reminders-write` and set **Contents** to **Read and write** (still only
   **jarvis-data**). Copy it. Add a to-do "Renew reminders write token" for 11 months away.
6. **Save both.** In the Mac **Terminal** app run
   `cd ~/Developer/jarvis-dashboard/worker-cron && npm run secrets`. Press **Return** to skip the
   first two (they are already saved), then paste the bot token, then the write token. For "Only
   count YOUR replies?" press **Return** (your server is private; recommended). You should see
   "Saved DISCORD_BOT_TOKEN." and "Saved JARVIS_WRITE_TOKEN.", then a list of names.
7. **Update the timer.** Run step 3 again (`npx wrangler deploy`). The next to-do or habit ping
   ends with "Reply **done** to tick it."

To use it: in Discord hover the ping → **Reply** → type `done` → Enter. Within 5 minutes you
get "✅ Laundry ticked." and the task is ticked in the app. When one ping lists several things,
`done` ticks them all and `done laundry` ticks only Laundry.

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
      Reply `done`: within 5 minutes "✅ Laundry ticked.", it is ticked in the app, no more pings.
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
- **"done" did nothing.** Check the reply is a Discord **Reply** to the ping (not a new message),
  the bot is in the server and can see #reminders (step 4), and **Message Content Intent** is on
  (step 2). In Cloudflare → **jarvis-reminders** → **Logs** the run note says why (for example
  "Discord said 403").
- **"Discord said 401".** The bot token was reset. Redo steps 3 and 6.

## For the builder (not needed to set up)

- The timer reads **only** `reminders/queue.json` (the next 48 hours, about a few KB). The app, Jarvis
  (after every block, to-do or habit change) and the news job (every run) rebuild it with
  `planReminders()`. At 18:00 it also reads `habits/log.json` once, so the habit list is current.
- Speed check: parsing `blocks.json` + `todos/items.json` takes about
  0.5 ms for 500 + 300 items, 1.7 ms for 2,000 + 1,000, and 5.4 ms for 5,000 + 3,000 (3 MB) on
  this Mac. Planning the 48 hours from those takes about another 5 ms, and big files need extra
  reads, so the timer keeps using the small queue file (the free plan allows 10 ms CPU).
- Limits used on the free plan: 1 GitHub read, 1 Discord post, 3 KV operations per run
  (about 290 KV writes a day of 1,000 allowed). With "reply done" on: +2 KV reads a run, and
  only while a to-do/habit ping is open (≤ 48 h) 1 Discord read of the channel; a `done` reply
  adds 2 GitHub calls per file ticked and 1 post. Writes are sha-conditional (a clash retries
  next run). Code: `worker-cron/src/run.ts` (checkReplies), `app/src/lib/reminderdone.ts`.

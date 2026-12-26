# Morning reads: setting it up

One Discord message each morning, in this order: your day and to-dos, important emails (Gmail and school), the school
classes site, the biggest world stories, then the biggest market stories with your own stocks first, and a quote of the day
at the very end.

**When it comes:** 7:45am, when your sleep time ends, because Jarvis never pings you in quiet hours. On Saturdays that is
1pm, after work. It comes with a normal buzz and is on your phone by 8am: if the emails are late it waits until
7:55am (1:10pm on Saturday), then sends what it has.
**What it holds:** for emails only who sent it, the topic, whether they need a reply, and a link that opens the email.
Never what an email says, and never an amount or a code. Plain code checks this twice and refuses the file otherwise.
**Quote of the day:** from an athlete, a leader, a wealthy business person or a thinker, taking turns, with who said it and
a link to where. It comes from a saved list of 120 in the app's code, each one found word for word on its source page, so
none repeats for four months. If the message is ever too long for Discord, the quote is left out, not the news.
Research only. Not financial advice.

Do these after this step is on `main`. About 20 minutes in all. Until step 1 is done, nothing is sent.

## 1. The Discord channel and the timer (about 5 minutes)

1. In Discord, click the **+** next to **Text channels**, name it `morning-reads`, tick **Private Channel**, and click
   **Create Channel**.
2. Right-click **#morning-reads** → **Edit Channel** → **Integrations** → **Webhooks** → **New Webhook** →
   **Copy Webhook URL**. It works like a password: never paste it into a chat.
3. Open the **Terminal** app and run `cd ~/Developer/jarvis-dashboard/worker-cron && npm run secrets`.
4. Press **Return** three times to keep what is already saved. When it asks for the **#morning-reads** webhook, paste it
   (nothing shows as you paste) and press **Return**. You should see **Saved DISCORD_WEBHOOK_URL_MORNING.** Then press
   **Return** three more times to skip your mate's questions.
5. In the same window run `npm run deploy`. This puts the new timer on Cloudflare (free). You should see
   **Deployed jarvis-reminders**.

The next morning you already get your day and the news. The emails part says "Not read this morning" until step 3.

## 2. Connect your accounts to Claude (about 5 minutes)

1. In your browser open **claude.ai**, click your name → **Settings** → **Connectors**.
2. **Gmail:** click **Connect** and sign in with Google.
3. Open Gmail's tool permissions there. Leave the **read-only** tools on, and set every **write/delete** tool to
   **Blocked** if you see that choice, otherwise **Needs approval**. This is the real lock: a routine may use any tool
   that is allowed. It applies to all your Claude chats, so Claude can't send Gmail for you anywhere until you change it back.
4. **Reconnect:** if it is in the list and says connected, there is nothing to do. If not, connect it with your
   school sign-in.
5. **School Outlook:** find **Microsoft 365** → **Connect** → sign in with your school account. If it says an
   **administrator must approve**, your school blocks it. Stop there: the message will say "School email: not connected"
   and everything else still works. If it does connect, block its write tools as in 3.

## 3. The routine (about 5 minutes)

1. Open **claude.ai/code/routines** and click **New task** (it may say **New**).
2. Name: `Jarvis morning reads`.
3. Paste this as the instructions:
   `Read jarvis-dashboard/jobs/morning-prompt.md and follow it exactly. Nobody is there to answer questions.`
4. **Trigger**: **Schedule**, every day, **7:10am**, Perth time.
5. **Repository**: add **jarvis-data** and **jarvis-dashboard**. (Not there? Open **Advanced settings**.)
6. **Cloud environment**: click it → **New environment** → name `No web` → **Network access** → **None** → add it, and
   pick it. This keeps it off the web; your connected accounts and GitHub still work.
7. **Advanced settings** → **Connectors**: keep only **Gmail**, **Microsoft 365** and **Reconnect**. Remove the rest.
8. Click **Create**, then **Run now** to try it.
   You should see it end with one line, such as `Gmail ok 3, school email not connected, Reconnect ok 2`.

Keep it separate from the two news routines: they open web pages, and this one must not.

## How to tell it works

- The next morning at 7:45, one message appears in #morning-reads, and only one.
- "Not read this morning": the routine did not run or did not save. Open it at claude.ai/code/routines and look at its last run.
- "Not ready this morning" under Today or the news: the 6:50am news job ran late or not at all. Check that the news timer
  key is in place (part 2 of `docs/news-routine.md`).
- "Broke the privacy rules": Claude's file held something it should not, so none of it was shown. Tell Claude Code.
- No message at all: check that **Pause all pings** is off in Settings → Alerts, then tell Claude Code.
- To stop it: switch the routine off, and delete the webhook in Discord.

## How it works (for Claude)

| Part | File |
|---|---|
| The routine's instructions; its checker; the shared rules | `jobs/morning-prompt.md`; `jobs/check-morning.mjs`; `jobs/morning-rules.mjs` |
| His day and the news → `morning/brief.json` (news job, runs from 05:00 to 13:00 Perth) | `jobs/morning-write.ts` |
| Building both halves into the message; when it may go | `app/src/lib/morning.ts` |
| Quote of the day: the list; checked at the source with `node jobs/check-quotes.mjs` (run after adding one; `--context` shows the words around it, to read who is speaking); picked in `quoteFor` | `jobs/quotes.json`, `jobs/check-quotes.mjs`, `app/src/lib/morning.ts` |
| Sending once a Perth day (Cloudflare, every 5 minutes, KV key `morning:sent`) | `worker-cron/src/morning.ts` |

The timer sends it, not GitHub: no new schedule in `.github/`, and it is on time. A refused message is tried again
5 minutes later; if Discord never answers at all, it is not sent again, so it can never arrive twice.

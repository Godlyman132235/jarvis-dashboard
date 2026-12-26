# News routine: two things only Sahaj can switch on

Jarvis's news works in two halves. GitHub **collects** the headlines (plain code, free). Claude's routine then
**reads** them four times a day, about 7:07am, 1:37pm, 5:15pm and 9:15pm Perth (the evening two since 26 Dec 2026): it scores every new article on both bars and writes
the summaries. These two steps make the first half punctual and let the second half open full articles.
Research only. Not financial advice.

## 1. Let Claude's routine open the news sites (about 3 minutes)

1. In Claude Code type `! pbcopy < ~/Developer/jarvis-dashboard/docs/news-sites.txt`. Nothing visible happens: the
   list of 39 free news sites is now copied.
2. In your browser open **claude.ai/code/routines** and click **Jarvis news, morning (7:07am Perth)**.
3. Open the menu next to its name and choose **Edit**.
4. Find **Cloud environment** (it may be under **Advanced settings**) and click the cloud icon.
5. Point at the environment in the list and click the small **settings** icon on its right. You should see
   **Edit cloud environment**.
6. Under **Network access** choose **Limited**. Leave **Allow package managers** ticked.
7. Click in **Allowed domains** and paste (Cmd+V). You should see one site per line.
8. Click **Save changes**. Both news routines use it from their next run.

## 2. Make the collecting punctual (about 5 minutes)

GitHub's own timer ran the news job once or twice a day instead of nine times. The reminders timer on
Cloudflare can start it on time, with a key that can only start jobs in this one project.

1. Open **github.com** → your photo → **Settings** → **Developer settings** → **Personal access tokens** →
   **Fine-grained tokens** → **Generate new token**.
2. Name: `jarvis-news-timer`. Expiration: **1 year**. Repository access: **Only select repositories** →
   **jarvis-dashboard**.
3. Permissions → Repository permissions → **Actions** → **Read and write**. Leave everything else alone.
4. Click **Generate token**, then the copy button. It starts with `github_pat_`. Never paste it into a chat.
5. Open the **Terminal** app and run `cd ~/Developer/jarvis-dashboard/worker-cron && npm run secrets`.
6. Press **Return** twice, to keep the two things already saved. When it asks for the **NEWS TIMER** token, paste
   it (nothing shows as you paste) and press **Return**. You should see **Saved JARVIS_ACTIONS_TOKEN.**
7. Add a to-do "Renew news timer key" for 11 months from today.

## How to tell it works

- Settings → Status → **News** says it was checked less than about 2 hours ago during the day.
- On a story, bright cyan dots are articles Claude has read. Tap one to see where it sits and why. Grey dots
  are articles it read but found no clear lean in. "Not read yet" under the bar counts the rest.

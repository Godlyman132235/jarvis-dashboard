# Setting up your Dashboard

Your Dashboard is at **https://mate-dashboard-1389.vercel.app**
(Sahaj will give you the password himself.)

It works on your Mac and your Android phone. Your schedule, to-do list, habits and holdings are
saved in your own private GitHub storage, so only you can see them, and they sync between your
phone and Mac within a minute. Updates arrive by themselves.

It takes about 15 minutes, once.

---

## Part 1: Make a free GitHub account (skip if you already have one)

1. On your Mac, go to **github.com/signup**.
2. Type your email, make a password and pick a username. **Remember the username.**
3. Do the puzzle check, then type the code GitHub emails you.
4. If it asks about plans, pick **Free** (or press "Skip personalization").

## Part 2: Make your private storage

1. On github.com, click the **+** at the top right, then **New repository**.
2. **Repository name:** `my-dashboard-data`
3. Choose **Private**. (Important: not Public.)
4. Turn on **Add README** (it may say "Add a README file").
5. Click **Create repository**. You should see a page with your new storage and a README file.

## Part 3: Make the key your Dashboard uses to save into it

1. Go to **github.com/settings/personal-access-tokens/new**
   (or: your picture at the top right → **Settings** → **Developer settings** (bottom of the left list)
   → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**).
2. **Token name:** `Dashboard sync`
3. **Expiration:** pick the longest option it offers. Write down the date; when it runs out, you
   make a new key the same way and paste it in (Part 4, step 4).
4. **Repository access:** choose **Only select repositories**, then pick **my-dashboard-data**.
5. **Permissions** → **Repository permissions** → find **Contents** → set it to **Read and write**.
   (Leave everything else as it is; "Metadata: Read-only" turns on by itself.)
6. Click **Generate token**, then **Generate token** again to confirm.
7. You'll see a long key starting with `github_pat_`. Click the copy button next to it.
   **GitHub shows it only once**, so paste it into a note for a few minutes. Never send it to anyone.

## Part 4: Set it up on your Mac

1. Open **Safari** and go to **https://mate-dashboard-1389.vercel.app**
2. You'll see a page saying **Dashboard.** and "Locked". Type the password Sahaj gave you and click
   **Unlock**. You should now see **DASHBOARD** at the top left.
3. Click **Settings** (bottom left, under Habits), then the **Sync** tab.
4. **GitHub token:** paste your `github_pat_…` key.
5. **Repo:** type your GitHub username, a slash, then `my-dashboard-data`.
   Example: `jsmith/my-dashboard-data`
6. Click **Save and sync**. Under the button it should say **Synced at …** (if it says something
   else, check the username and the key).
7. Put it in your Dock: in Safari's menu bar click **File** → **Add to Dock** → **Add**.
   It now opens like an app.
   (On a Mac older than macOS 14 Sonoma, use Chrome instead: open the address, click the **⋮** menu
   → **Cast, save and share** → **Install page as app…** → **Install**.)

## Part 5: Set it up on your Android phone

1. Get the `github_pat_…` key onto your phone. Easiest: email it to yourself, and delete that
   email once you've pasted it.
2. Open **Chrome** and go to **https://mate-dashboard-1389.vercel.app**
3. Type the password and tap **Unlock**.
4. Tap **Settings** → **Sync**. Paste the key in **GitHub token**, type the same **Repo** as on the
   Mac (`your-username/my-dashboard-data`), tap **Save and sync**. It should say **Synced at …**
5. Put it on your home screen: tap Chrome's **⋮** menu → **Add to Home screen** → **Install**
   (or **Add**). It now opens like an app.
6. Test it: add a task on your phone, then look at your Mac. It shows up within a minute.

## Good to know

- **Updates** arrive by themselves. If something looks old, close the app and open it again.
- **Your data** is only in your `my-dashboard-data` storage. Sahaj can't see it.
- **"GitHub token was refused"** in Settings → Sync means your key ran out: make a new one
  (Part 3) and paste it in on each device.
- Delete the note or email that had your key in it once both devices say **Synced**.

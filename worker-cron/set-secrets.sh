#!/bin/bash
# Saves the reminders timer's two secrets on Cloudflare under the right names (Part 2c).
# Run it in the Mac Terminal app:  cd ~/Developer/jarvis-dashboard/worker-cron && npm run secrets
# It asks for each value (hidden while you paste), checks it looks right, then sends it to
# Cloudflare through stdin, so the value never becomes a secret's name and never shows on screen.
set -u
cd "$(dirname "$0")" || exit 1

if [ ! -t 0 ]; then
  echo "Run this in the Mac Terminal app (not inside Claude Code), so you can paste privately."
  exit 1
fi

ask() { # $1 = question, $2 = pattern the value must match, $3 = what it should start with
  local v
  while true; do
    printf '%s\n> ' "$1" >&2
    IFS= read -rs v
    echo >&2
    v="$(printf '%s' "$v" | tr -d '[:space:]')"
    if printf '%s' "$v" | grep -Eq "$2"; then
      printf '%s' "$v"
      return 0
    fi
    echo "That doesn't look right: it should start with $3. Copy it again and paste it." >&2
  done
}

TOKEN="$(ask 'Paste the read-only GitHub token (starts with github_pat_), then press Return:' '^github_pat_[A-Za-z0-9_]{20,}$' 'github_pat_')"
printf '%s' "$TOKEN" | npx wrangler secret put JARVIS_READ_TOKEN >/dev/null 2>&1 \
  && echo "Saved JARVIS_READ_TOKEN." || { echo "Cloudflare did not take the token. Send Claude a screenshot of this window."; exit 1; }
unset TOKEN

HOOK="$(ask 'Paste the Discord #reminders webhook address (starts with https://discord.com/api/webhooks/), then press Return:' '^https://((ptb|canary)\.)?discord(app)?\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+$' 'https://discord.com/api/webhooks/')"
printf '%s' "$HOOK" | npx wrangler secret put DISCORD_WEBHOOK_URL_2 >/dev/null 2>&1 \
  && echo "Saved DISCORD_WEBHOOK_URL_2." || { echo "Cloudflare did not take the address. Send Claude a screenshot of this window."; exit 1; }
unset HOOK

echo
echo "Secrets now on Cloudflare (names only; there should be exactly these two):"
npx wrangler secret list 2>/dev/null | grep -o '"name": *"[^"]*"' | sed -E 's/"name": *"(.{0,30}).*"/  \1/'
echo
echo "Done. Tell Claude: secrets done."

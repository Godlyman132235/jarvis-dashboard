#!/bin/bash
# Saves the reminders timer's secrets on Cloudflare under the right names (Part 2c; Part 3e adds the optional 'reply done' ones).
# Run it in the Mac Terminal app:  cd ~/Developer/jarvis-dashboard/worker-cron && npm run secrets
# It asks for each value (hidden while you paste), checks it looks right, then sends it to
# Cloudflare through stdin, so the value never becomes a secret's name and never shows on screen.
set -u
cd "$(dirname "$0")" || exit 1

if [ ! -t 0 ]; then
  echo "Run this in the Mac Terminal app (not inside Claude Code), so you can paste privately."
  exit 1
fi

ask() { # $1 = question, $2 = pattern the value must match, $3 = what it should start with. Return alone = skip.
  local v
  while true; do
    printf '%s\n> ' "$1" >&2
    IFS= read -rs v
    echo >&2
    v="$(printf '%s' "$v" | tr -d '[:space:]')"
    if [ -z "$v" ]; then
      printf ''
      return 0
    fi
    if printf '%s' "$v" | grep -Eq "$2"; then
      printf '%s' "$v"
      return 0
    fi
    echo "That doesn't look right: it should start with $3. Copy it again and paste it (or press Return to skip)." >&2
  done
}

save() { # $1 = secret name, $2 = value, $3 = what it is (for the message)
  if [ -z "$2" ]; then
    echo "Skipped $1 (the one already saved, if any, stays)."
    return 0
  fi
  printf '%s' "$2" | npx wrangler secret put "$1" >/dev/null 2>&1 \
    && echo "Saved $1." || { echo "Cloudflare did not take the $3. Send Claude a screenshot of this window."; exit 1; }
}

echo "Press Return on any question to skip it and keep what is already saved."
echo
SAVED="$(npx wrangler secret list 2>/dev/null)"
need() { # $1 = secret name, $2 = value: a required secret can be skipped only if it is already saved
  [ -n "$2" ] && return 0
  printf '%s' "$SAVED" | grep -q "\"$1\"" && return 0
  echo "$1 is not saved yet, so it can't be skipped. Paste it, please." >&2
  return 1
}

while :; do
  V="$(ask 'Paste the READ-ONLY GitHub token (starts with github_pat_), then press Return:' '^github_pat_[A-Za-z0-9_]{20,}$' 'github_pat_')"
  need JARVIS_READ_TOKEN "$V" && break
done
save JARVIS_READ_TOKEN "$V" token; unset V

while :; do
  V="$(ask 'Paste the Discord #reminders webhook address (starts with https://discord.com/api/webhooks/), then press Return:' '^https://((ptb|canary)\.)?discord(app)?\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+$' 'https://discord.com/api/webhooks/')"
  need DISCORD_WEBHOOK_URL_2 "$V" && break
done
save DISCORD_WEBHOOK_URL_2 "$V" address; unset V

echo
echo "For 'reply done' (optional, see docs/reminders-setup.md, 'Reply done to tick'):"
V="$(ask 'Paste the Discord BOT token (from the Bot page, three parts with dots), then press Return:' '^[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{20,}$' 'letters and numbers with two dots')"
save DISCORD_BOT_TOKEN "$V" 'bot token'; unset V

V="$(ask 'Paste the READ-AND-WRITE GitHub token jarvis-reminders-write (starts with github_pat_), then press Return:' '^github_pat_[A-Za-z0-9_]{20,}$' 'github_pat_')"
save JARVIS_WRITE_TOKEN "$V" token; unset V

V="$(ask 'Only count YOUR replies? Paste your Discord user ID (numbers only), or press Return to skip:' '^[0-9]{15,22}$' 'numbers only')"
save DISCORD_OWNER_ID "$V" 'user ID'; unset V

echo
echo "Secrets now on Cloudflare (names only):"
npx wrangler secret list 2>/dev/null | grep -o '"name": *"[^"]*"' | sed -E 's/"name": *"(.{0,30}).*"/  \1/'
echo
echo "Done. Tell Claude: secrets done."

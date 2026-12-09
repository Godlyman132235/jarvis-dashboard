# 01 Goals

Why this fork exists: Roamies is already good. Sahaj wants it to be his personal agent ("Jarvis") that knows
his context, works with his Jarvis dashboard, and stops wasting his time and tokens.

## Must not break (priority 1)
- Voice understanding: hold Control+Option, speak, let go. It must understand him whatever AI provider is picked.
- Everything that works today. If a change risks a working feature, stop and ask.

## Changes he wants (rough order)
1. **No auto-update into upstream.** The app may tell him a new upstream version exists; it must never install it
   over his fork (see 04-safeguards.md).
2. **Replies stay on screen.** A written reply stays in its bubble/panel until he presses Escape, like drawings do
   now (upstream's "Keep replies up" switch on the Speaking page may already cover this; try it first).
   Escape closes one thing at a time (newest first), not everything.
3. **Bottom tap-to-talk tab** (like Wispr Flow): a small tab at the bottom of the screen, closed until he opens it.
4. **Side tabs stay open until he closes them.**
5. **Never give up:** if a step fails, try another way; if stuck, ask one short question; after 5 tries, stop and
   say in one line what blocked it.
6. **Memory between chats:** it remembers what matters from earlier chats without him repeating it.
7. **Fewer Allow prompts:** ask only for payments, messages/emails to other people and deleting files
   (details in 02-behaviour-rules.md).
8. **Lower token use on small jobs:** small asks use a small model and a short prompt; big jobs get the strong one.
9. **Jarvis link:** the dashboard's bottom chat bar can ask Roamies to do things only Roamies can do
   (see 03-jarvis-link.md; options there, Sahaj confirms before any build).
10. **Provider choice stays open:** Claude Pro sign-in plus API keys from OpenRouter, NVIDIA, Anthropic, OpenAI and
    others, so a friend can use it with their own provider.

## Not in Roamies
- Stock analyst pages (analyst views, future expectations, financial statements first, then buyers and sellers)
  live in the Jarvis dashboard, not in Roamies. Roamies can open them or fetch for them.
  Free data only; say "no data" rather than guess; general information, not licensed advice.

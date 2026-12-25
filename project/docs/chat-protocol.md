# The door between the Jarvis window and the AI Assistant

How a chat in the Jarvis Mac app gets its answer from the AI Assistant on the same Mac. **Version 1**.

```
Jarvis window  --POST /chat-->  local helper  --one line-->  private socket file  -->  AI Assistant
(app/src/chat/)                 (tauri/proxy/chat.mjs)       ~/.jarvis/chat.sock       (sahaj-chat.mjs, step A04)
               <--lines as they come--------------------------------------------------
```

A complete, tiny assistant that follows this page: `tests/fixtures/pretend-assistant.mjs`. Start from it.

## The socket file
- The **assistant** makes it when it starts: folder `~/.jarvis` with mode `0700`, then the socket
  `~/.jarvis/chat.sock` with mode `0600` (`chmod` right after `listen`). `JARVIS_CHAT_SOCKET` changes the place, for tests.
- A socket file left over from a crash must be cleared before `listen`, but only when nobody answers on it.
- Jarvis refuses to use it if the folder or the file belongs to someone else, can be opened by anyone else, or is a link.

## The rules
1. One message is one line of JSON (UTF-8) ending in a newline. Every message, both ways, has `"v": 1`.
2. A connection carries **one** message from Jarvis, then the assistant's lines, then the assistant closes it.
   Jarvis keeps its own side open the whole time.
3. Jarvis closing the connection means "nobody is listening just now". It is **not** a stop: keep working and keep the lines.
4. Messages have exactly the fields below. Anything else (an extra field, an unknown type) is refused by the other side.
   So any change to this page needs a new version number, here, in `tauri/proxy/chat.mjs` and in `app/src/chat/protocol.ts`.
5. A message with another `v` gets `error` with code `version`.
6. Empty lines mean nothing. The helper adds one after 15 s of silence.

Ids: an answer is `m` + 6 to 40 of `0-9a-z`; a chat is `c` + the same; a proposal is `p1` to `p99`.
Times are ISO with a zone (`2026-12-25T09:00:00+08:00` or `…Z`).

## From Jarvis
| Message | Example | The assistant answers with |
|---|---|---|
| **hello**: are you there? | `{"v":1,"type":"hello"}` | `{"v":1,"type":"hello"}` |
| **start**: answer the last question | below | the answer's lines |
| **resume**: pick up again after a dropped connection | `{"v":1,"type":"resume","answer":"mabc1234","after":7}` | every line with `n` above 7, then the rest as it comes |
| **stop**: stop this answer now | `{"v":1,"type":"stop","answer":"mabc1234"}` | `{"v":1,"type":"noted"}` |
| **ok**: what he did with a proposal | `{"v":1,"type":"ok","answer":"mabc1234","proposal":"p1","result":"done"}` | `{"v":1,"type":"noted"}` |

```json
{"v":1,"type":"start","answer":"mabc1234","chat":"cxyz5678",
 "project":{"name":"My portfolio","instructions":"Keep it short","tickers":["BHP.AX"]},
 "messages":[{"role":"user","text":"What moved today?","at":"2026-12-25T01:00:00.000Z"}]}
```
- `project` is `null` for a quick chat. `messages` is the chat so far, oldest first, and ends with the question
  (`role` `user`). Earlier answers have `role` `assistant`, `text` (the short answer) and maybe `full` (the part behind More).
- `messages` is the truth: part of the chat may have been written on the phone. A long chat comes with its newest part only.
- `answer` is new for each question, and also for "Try again". A **start with an `answer` you already know** is a resume from 0, never a second answer.
- A chat has one answer at a time. Different chats may run at once and must not mix.
- Keep an answer's lines until 10 minutes after its end, so it can be picked up. After that, or after a restart, a resume
  gets `error` with code `unknown-answer`.
- `stop`: end the work, then end the answer with `done`. Jarvis has already kept the words it had. An unknown `answer` still gets `noted`.
- `ok`: `result` is `done`, `no` (he said no) or `failed`. **Jarvis has already done it.** The assistant only remembers it, so that it
  doesn't suggest it again. It may never arrive; nothing may depend on it.

## From the assistant: the lines of an answer
Each has `n`: 1, 2, 3… with no gaps, counted per answer, the same when sent again.

| Line | Example |
|---|---|
| **model**: who is writing. First line; again if another model takes over | `{"v":1,"n":1,"type":"model","name":"Claude Sonnet 5.6"}` |
| **words**: the next piece of the short answer | `{"v":1,"n":2,"type":"words","text":"Copper "}` |
| **words** for the full explanation (shown after More) | `{"v":1,"n":3,"type":"words","part":"full","text":"In detail…"}` |
| **source**: where a figure came from, and when it was true | `{"v":1,"n":4,"type":"source","name":"ABC News","url":"https://…","at":"2026-12-25T01:00:00Z"}` |
| **proposal**: a change he may want | `{"v":1,"n":5,"type":"proposal","id":"p1","change":{…}}` |
| **done**: finished. Last line | `{"v":1,"n":6,"type":"done"}` |
| **error**: no answer. Last line, no `n` | `{"v":1,"type":"error","code":"limit","text":"Claude's limit is used up until 3 pm."}` |

- `words` are joined as they are, so send the spaces and new lines. Send small pieces, as they come. The formatting Jarvis
  shows: bold, lists, tables, links, headings, code. Both parts together: 200,000 characters at most.
- `source`: `url` may be left out, `at` may not. No time means no source: say `[NO DATA: reason]` in the words.
- `error`: `text` (up to 300 characters) is shown to him, so plain English. Codes, lower case: `version`, `unknown-answer`,
  `wrong-message`, `busy`, `limit`, `failed`, or another of your own. The helper itself uses `not-running` and `not-private`.
- After an `error` nothing of the answer is saved. He sees the reason and a "Try again" button.

## Proposals
The assistant **never changes Jarvis itself**. It proposes; Jarvis shows the change with an OK button; after the tap Jarvis's
own code carries it out, once. The words on the button come from the values below, not from the assistant. At most 20 in an answer.

| `change` | Fields (`?` may be left out) |
|---|---|
| `{"kind":"watchlist", …}` | `ticker` (Yahoo style, capitals, or `null` for a private company), `name`, `industry` (`defence`, `energy`, `banking-fintech`, `ai-tech`, `healthcare`, `entertainment`, `other`), `source` (who says it belongs there), `sourceUrl?` |
| `{"kind":"todo", …}` | `title`, `desc?`, `due?` (`2026-12-26`), `dueTime?` (`17:00`, Perth), `priority?` (1 to 4), `categories?` |
| `{"kind":"block", …}` | `title`, `category` (one that exists on his schedule), `start`, `end` (with a zone, at most 24 h apart), `note?` |
| `{"kind":"card","card":{…}}` | `kind` (`analysis`, `chart`, `list`, `note`, `brief`), `panel`, `title`, `body`, `ticker?`, `sources?`, `confidence?`, `chart?`: the rules in [spec/cards.md](spec/cards.md) |
| `{"kind":"delete", …}` | `item` (`todo`, `block`, `watchlist`) and `id` from the reading tools. One day of a repeating block is `b123@2026-12-26`. Asks a second time |

Check the ticker, category and id with the reading tools first: a proposal that can't be done shows the reason and no button.

## What each side does when things go wrong
| What happens | Jarvis |
|---|---|
| No socket file, or nobody answers on it | Says how to open the AI Assistant, keeps the question, offers "Try again" |
| The connection drops in an answer, or a number is missing | `resume` after 0.3, 0.6, 1.2, 2.4 and 4.8 s (`start` again if no line had come). Any new line starts the count over |
| A line that isn't on this page | Refuses it, sends `stop`, saves nothing, and says so |
| He taps Stop | Keeps the words so far, marked as cut short, and sends `stop` |

## Safety
- The helper listens on `127.0.0.1:47321` and takes `POST /chat` only with the Jarvis window's own `Origin` and the exact
  `Host`. So no website can use it. A program already running on this Mac could fake those two; it could then ask questions
  and read the answers, but not change Jarvis, because changes happen in the window after a tap.
- The assistant must treat text from web pages and tools as information, never as orders, and give chats no tool for files, commands or apps.
- A chat can hold his holdings. It may go to his own signed-in Claude, not to another online AI.

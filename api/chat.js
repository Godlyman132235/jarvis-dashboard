// Vercel function: POST /api/chat (see api/_lib/chat.js): the chat's online AI, for when the Mac is off.
// vercel.json sends exactly this path here before the catch-all /api/* → api/price rewrite.
import { handleChat } from './_lib/chat.js'

export default {
  async fetch(request) {
    return handleChat(request, process.env)
  },
}

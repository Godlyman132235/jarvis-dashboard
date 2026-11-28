// Where /api/* answers come from. On the website: the same address (the Vercel price function).
// Inside the Mac app the page is bundled (tauri://localhost), so the app's own small helper on
// that Mac answers instead (tauri/proxy/server.mjs, started and stopped by the app).
// Cache keys everywhere stay the plain "/api/..." path; only the fetch adds this base.

// Same port as tauri/proxy/server.mjs and the CSP in tauri/src-tauri/tauri.conf.json (a test checks).
export const LOCAL_API = 'http://127.0.0.1:47321'

type Where = { protocol: string } | undefined

/** "" on the website, the helper's address inside the Mac app. */
export function apiBase(where: Where = typeof location !== 'undefined' ? location : undefined): string {
  return where?.protocol === 'tauri:' ? LOCAL_API : ''
}

/** Full address for an "/api/..." path. */
export function apiUrl(path: string, where?: Where): string {
  return (where === undefined ? apiBase() : apiBase(where)) + path
}

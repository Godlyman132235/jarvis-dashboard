// Password lock for the whole site. Runs in front of every request, static files and /api
// included, from the root middleware.js (Vercel Routing Middleware). Plain Web APIs only, so the
// same code is tested in Node (tests/lock.test.mjs). Moved from Cloudflare Pages on 27 Nov 2026
// with the same password check and the same cookie.
//
// Environment variables (Vercel → Project → Settings → Environment Variables; never in the repo):
//   SITE_PASSWORD  Sahaj's password. Changing it logs out every device.
//   SESSION_KEY    long random key that signs the device cookie. Changing it also logs out every device.
// If either is missing, the site stays shut (503) rather than open.

export const COOKIE = "__Host-jarvis";
export const MAX_AGE = 400 * 24 * 60 * 60; // 400 days: the longest a browser keeps a cookie
export const RENEW_AFTER = 30 * 24 * 60 * 60; // refresh the cookie once a month while in use
const LOGIN_PATH = "/__login";
const LOGOUT_PATH = "/__logout";
const WRONG_PASSWORD_DELAY_MS = 1500; // slows down guessing
// The only files served without the password: the home-screen icon and name. Phones (and Google, for Android)
// fetch these without the login cookie, so behind the lock the home screen gets no icon. Nothing private in them.
export const PUBLIC_FILES = new Set(["/icon-home-180.png", "/icon-home-192.png", "/icon-home-512.png", "/icon.svg", "/manifest.webmanifest"]);

const enc = new TextEncoder();

async function hmac(key, message) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

// Signing key mixes both secrets, so changing either one invalidates old cookies.
const signingKey = (env) => `${env.SESSION_KEY}\n${env.SITE_PASSWORD}`;

export async function makeToken(env, issuedAt) {
  return `${issuedAt}.${toHex(await hmac(signingKey(env), `v1.${issuedAt}`))}`;
}

// Returns the issue time (seconds) if the token is genuine and not expired, else null.
export async function checkToken(env, token, now) {
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(token || "");
  if (!m) return null;
  const issuedAt = Number(m[1]);
  if (issuedAt > now + 60 || now - issuedAt > MAX_AGE) return null;
  const expected = enc.encode(await makeToken(env, issuedAt));
  return sameBytes(expected, enc.encode(token)) ? issuedAt : null;
}

export async function passwordMatches(env, attempt) {
  // Compare HMACs (fixed length) so the check takes the same time whatever is typed.
  const a = await hmac(env.SESSION_KEY, `pw.${attempt}`);
  const b = await hmac(env.SESSION_KEY, `pw.${env.SITE_PASSWORD}`);
  return sameBytes(a, b);
}

function readCookie(request, name) {
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > -1 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

const cookieHeader = (value, maxAge) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;

// Only allow redirects back to a path on this site (stops "//evil.com" tricks).
export function safeNext(raw) {
  return typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\")
    ? raw
    : "/";
}

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The friend's copy (VITE_EDITION=dashboard, docs/friend-edition.md) never says Jarvis, here either. */
export const siteName = (env) => (String(env.VITE_EDITION ?? "").trim().toLowerCase() === "dashboard" ? "Dashboard" : "Jarvis");

function loginPage(env, next, { wrong = false, status = 401 } = {}) {
  const name = siteName(env);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${name} · locked</title>
<meta name="apple-mobile-web-app-title" content="Dashboard"><link rel="apple-touch-icon" href="/icon-home-180.png">
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="manifest" href="/manifest.webmanifest"><style>
:root{--bg:#0B0B10;--card:#1A1B26;--border:#262838;--text:#F2F2F2;--muted:#9A9AA8;--accent:#F26B2B;--down:#E5484D}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;
background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;
background-image:radial-gradient(60% 50% at 0% 100%,#1A2240 0%,transparent 70%),radial-gradient(55% 45% at 100% 0%,#3A1A0E 0%,transparent 70%)}
form{width:100%;max-width:360px;background:var(--card);border:1px solid var(--border);border-radius:12px;padding:28px}
h1{margin:0 0 4px;font-size:26px}h1 span{color:var(--accent)}p{margin:0 0 20px;color:var(--muted);font-family:Georgia,serif;font-style:italic}
input{width:100%;padding:12px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:16px}
button{margin-top:12px;width:100%;padding:12px;border:0;border-radius:10px;background:var(--accent);color:#0B0B10;font-weight:600;font-size:16px;cursor:pointer}
.err{margin-top:12px;color:var(--down);font-size:14px}</style></head><body>
<form method="post" action="${LOGIN_PATH}"><h1>${name}<span>.</span></h1><p>Locked. This device will be remembered.</p>
<input type="hidden" name="next" value="${escapeHtml(next)}">
<input type="password" name="password" autocomplete="current-password" placeholder="Password" autofocus required>
<button type="submit">Unlock</button>${wrong ? '<div class="err">Wrong password.</div>' : ""}</form></body></html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}

/**
 * The lock for one request. Returns a Response to send instead of the site (login page,
 * redirect, 503), or `{ pass: true, setCookie }` to let it through; `setCookie` renews the
 * device cookie once a month while in use (null otherwise).
 */
export async function lock(request, env, now = Math.floor(Date.now() / 1000)) {
  const url = new URL(request.url);

  if (!env.SITE_PASSWORD || !env.SESSION_KEY) {
    return new Response("Locked: password not set up yet.", { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  if (PUBLIC_FILES.has(url.pathname) && (request.method === "GET" || request.method === "HEAD")) return { pass: true, setCookie: null };

  if (url.pathname === LOGOUT_PATH) {
    return new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": cookieHeader("", 0) } });
  }

  if (url.pathname === LOGIN_PATH && request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const target = safeNext(form?.get("next"));
    if (form && (await passwordMatches(env, String(form.get("password") ?? "")))) {
      return new Response(null, {
        status: 303,
        headers: { Location: target, "Set-Cookie": cookieHeader(await makeToken(env, now), MAX_AGE), "Cache-Control": "no-store" },
      });
    }
    await new Promise((r) => setTimeout(r, env.WRONG_PASSWORD_DELAY_MS ?? WRONG_PASSWORD_DELAY_MS));
    return loginPage(env, target, { wrong: true });
  }

  const issuedAt = await checkToken(env, readCookie(request, COOKIE), now);
  if (issuedAt === null) {
    const back = url.pathname === LOGIN_PATH ? "/" : url.pathname + url.search;
    return loginPage(env, safeNext(back));
  }
  if (url.pathname === LOGIN_PATH) return Response.redirect(new URL("/", url), 303);

  if (now - issuedAt < RENEW_AFTER) return { pass: true, setCookie: null };
  return { pass: true, setCookie: cookieHeader(await makeToken(env, now), MAX_AGE) };
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { lock, PUBLIC_FILES, makeToken, checkToken, safeNext, COOKIE, MAX_AGE, RENEW_AFTER } from "../api/_lib/lock.js";
import middleware from "../middleware.js";

const env = { SITE_PASSWORD: "correct horse battery staple", SESSION_KEY: "k".repeat(64), WRONG_PASSWORD_DELAY_MS: 0 };
const BASE = "https://jarvis-dashboard-1389.vercel.app"; // the live Vercel address
const now = () => Math.floor(Date.now() / 1000);

// One request through the lock; "the app" answers 200 when the lock lets it through.
async function call(path, { method = "GET", cookie, form, envOverride } = {}) {
  const headers = new Headers();
  if (cookie) headers.set("Cookie", cookie);
  const body = form ? new URLSearchParams(form) : undefined;
  const r = await lock(new Request(BASE + path, { method, headers, body }), envOverride ?? env);
  if (r instanceof Response) return { res: r, reachedApp: false };
  const out = new Headers();
  if (r.setCookie) out.set("Set-Cookie", r.setCookie);
  return { res: new Response("APP", { status: 200, headers: out }), reachedApp: true };
}

test("no cookie → login page, app not reached", async () => {
  const { res, reachedApp } = await call("/");
  assert.equal(res.status, 401);
  assert.equal(reachedApp, false);
  assert.match(await res.text(), /type="password"/);
});

test("static files are locked too", async () => {
  const { res, reachedApp } = await call("/assets/app.js");
  assert.equal(res.status, 401);
  assert.equal(reachedApp, false);
});

test("only the home-screen icon and name open without the password", async () => {
  for (const p of PUBLIC_FILES) assert.equal((await call(p)).reachedApp, true, p);
  for (const p of ["/", "/index.html", "/icon-home-180.png/x", "/icon-home-180.png%2f..%2findex.html", "//icon.svg", "/ICON.SVG", "/api/price", "/api/feeds?path=/icon.svg", "/assets/icon.svg"])
    assert.equal((await call(p)).reachedApp, false, p);
  assert.equal((await call("/icon.svg", { method: "POST" })).reachedApp, false);
  assert.equal((await call("/icon.svg", { envOverride: {} })).res.status, 503);
});

test("every icon the phones are told about exists and is public; the name is Dashboard", async () => {
  const app = new URL("../app/", import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL("manifest.json", app), "utf8"));
  assert.equal(manifest.name, "Dashboard");
  assert.equal(manifest.short_name, "Dashboard");
  const html = readFileSync(new URL("index.html", app), "utf8") + (await (await call("/")).res.text());
  const used = [...manifest.icons.map((i) => i.src), ...[...html.matchAll(/<link rel="(?:apple-touch-icon|icon)" href="([^"]+)"/g)].map((m) => m[1])];
  for (const p of used) {
    assert.ok(PUBLIC_FILES.has(p), `${p} is behind the lock`);
    assert.ok(existsSync(new URL(`public${p}`, app)), `${p} is missing`);
  }
  assert.equal(html.match(/apple-mobile-web-app-title" content="Dashboard"/g).length, 2);
});

test("missing secrets → site stays shut (503)", async () => {
  const { res, reachedApp } = await call("/", { envOverride: { SESSION_KEY: "x" } });
  assert.equal(res.status, 503);
  assert.equal(reachedApp, false);
});

test("wrong password → 401, no cookie", async () => {
  const { res } = await call("/__login", { method: "POST", form: { password: "nope", next: "/" } });
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("Set-Cookie"), null);
  assert.match(await res.text(), /Wrong password/);
});

test("right password → secure long-lived cookie and redirect back", async () => {
  const { res } = await call("/__login", { method: "POST", form: { password: env.SITE_PASSWORD, next: "/todo?tab=1" } });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "/todo?tab=1");
  const c = res.headers.get("Set-Cookie");
  assert.match(c, new RegExp(`^${COOKIE}=`));
  for (const flag of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/", `Max-Age=${MAX_AGE}`]) assert.ok(c.includes(flag), flag);
});

test("valid cookie → app reached", async () => {
  const token = await makeToken(env, now());
  const { res, reachedApp } = await call("/", { cookie: `${COOKIE}=${token}` });
  assert.equal(res.status, 200);
  assert.equal(reachedApp, true);
  assert.equal(res.headers.get("Set-Cookie"), null);
});

test("tampered, expired, or old-password cookies are rejected", async () => {
  const t = now();
  const good = await makeToken(env, t);
  assert.equal(await checkToken(env, good.slice(0, -1) + (good.endsWith("0") ? "1" : "0"), t), null);
  assert.equal(await checkToken(env, await makeToken(env, t - MAX_AGE - 1), t), null);
  assert.equal(await checkToken({ ...env, SITE_PASSWORD: "new password" }, good, t), null);
  assert.equal(await checkToken(env, "garbage", t), null);
});

test("cookie older than a month is renewed", async () => {
  const token = await makeToken(env, now() - RENEW_AFTER - 10);
  const { res, reachedApp } = await call("/", { cookie: `${COOKIE}=${token}` });
  assert.equal(reachedApp, true);
  assert.match(res.headers.get("Set-Cookie") ?? "", new RegExp(`^${COOKIE}=`));
});

test("redirects never leave the site", () => {
  for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "", null]) assert.equal(safeNext(bad), "/");
  assert.equal(safeNext("/schedule"), "/schedule");
});

test("logout clears the cookie", async () => {
  const { res } = await call("/__logout");
  assert.equal(res.status, 303);
  assert.match(res.headers.get("Set-Cookie"), /Max-Age=0/);
});

test("Vercel middleware: locked → login page; unlocked → continue (x-middleware-next) with renewal cookie", async () => {
  const saved = { ...process.env };
  Object.assign(process.env, { SITE_PASSWORD: env.SITE_PASSWORD, SESSION_KEY: env.SESSION_KEY });
  try {
    const locked = await middleware(new Request(BASE + "/api/fx?base=USD&to=AUD"));
    assert.equal(locked.status, 401);
    assert.equal(locked.headers.get("x-middleware-next"), null);
    const fresh = await makeToken(env, now());
    const ok = await middleware(new Request(BASE + "/", { headers: { Cookie: `${COOKIE}=${fresh}` } }));
    assert.equal(ok.headers.get("x-middleware-next"), "1");
    assert.equal(ok.headers.get("Set-Cookie"), null);
    const old = await makeToken(env, now() - RENEW_AFTER - 10);
    const renewed = await middleware(new Request(BASE + "/", { headers: { Cookie: `${COOKIE}=${old}` } }));
    assert.equal(renewed.headers.get("x-middleware-next"), "1");
    assert.match(renewed.headers.get("Set-Cookie") ?? "", new RegExp(`^${COOKIE}=`));
    delete process.env.SITE_PASSWORD;
    assert.equal((await middleware(new Request(BASE + "/"))).status, 503);
  } finally {
    for (const k of ["SITE_PASSWORD", "SESSION_KEY"]) if (k in saved) process.env[k] = saved[k]; else delete process.env[k];
  }
});

test("the password page says Jarvis, or Dashboard on the friend's site (VITE_EDITION=dashboard)", async () => {
  const env = { SITE_PASSWORD: "pw", SESSION_KEY: "k".repeat(64) };
  const page = async (e) => (await lock(new Request("https://site.example/"), e)).text();
  const mine = await page(env);
  assert.match(mine, /<title>Jarvis · locked<\/title>/);
  assert.match(mine, /<h1>Jarvis<span>/);
  const friend = await page({ ...env, VITE_EDITION: "dashboard" });
  assert.match(friend, /<title>Dashboard · locked<\/title>/);
  assert.doesNotMatch(friend, /jarvis/i);
});

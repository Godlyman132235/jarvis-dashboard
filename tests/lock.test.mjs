import { test } from "node:test";
import assert from "node:assert/strict";
import { onRequest, makeToken, checkToken, safeNext, COOKIE, MAX_AGE, RENEW_AFTER } from "../functions/_middleware.js";

const env = { SITE_PASSWORD: "correct horse battery staple", SESSION_KEY: "k".repeat(64), WRONG_PASSWORD_DELAY_MS: 0 };
const BASE = "https://jarvis-dashboard-bew.pages.dev";
const now = () => Math.floor(Date.now() / 1000);

function call(path, { method = "GET", cookie, form, envOverride } = {}) {
  const headers = new Headers();
  if (cookie) headers.set("Cookie", cookie);
  const body = form ? new URLSearchParams(form) : undefined;
  let reachedApp = false;
  const ctx = {
    request: new Request(BASE + path, { method, headers, body }),
    env: envOverride ?? env,
    next: async () => { reachedApp = true; return new Response("APP", { status: 200 }); },
  };
  return onRequest(ctx).then((res) => ({ res, reachedApp }));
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

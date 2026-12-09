// Staff sign-in, against the real Express app. Env is set before the server
// loads. The database is a temp file and is removed at the end.
//
//   node scripts/rtcs-staff-test.mjs
//
// Covers: password set / unset / wrong, constant-time helper, existing client
// cookie and password-only login, CEO View and Team Performance unlock, sync
// (including the extra request header). Runs every check, then exits non-zero
// if any failed.

import crypto from "crypto";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rtcs-staff-"));
const SESSION_MARKER = "limehouse-session-v1";
const COOKIE_NAME = "limehouse_auth";
const OWNER_PASSWORD = "owner-password-test-value";
const STAFF_PASSWORD = "staff-password-test-value";
const VIEW_PASSWORD = "view-password-test-value";
const CSRF = "LimehouseDashboard";

process.env.NODE_ENV = "test";
process.env.DASHBOARD_NO_LISTEN = "1";
process.env.LIMEHOUSE_DB_PATH = path.join(tmp, "dashboard.sqlite");
process.env.DASHBOARD_PASSWORD = OWNER_PASSWORD;
process.env.RTCS_STAFF_PASSWORD = STAFF_PASSWORD;
process.env.CEO_VIEW_PASSWORD = VIEW_PASSWORD;
process.env.BUILDIUM_CLIENT_ID = "";
process.env.BUILDIUM_CLIENT_SECRET = "";
process.env.RENTENGINE_API_TOKEN = "";
process.env.LEADSIMPLE_API_KEY = "";
process.env.PORT = "0";

const leaks = [];
const SECRETS = [OWNER_PASSWORD, STAFF_PASSWORD, VIEW_PASSWORD];
function watch(secret) {
  if (secret && !SECRETS.includes(secret)) SECRETS.push(secret);
}
for (const method of ["log", "info", "warn", "error", "debug"]) {
  const orig = console[method].bind(console);
  console[method] = (...args) => {
    const text = args.map((a) => {
      if (typeof a === "string") return a;
      try { return JSON.stringify(a); } catch { return String(a); }
    }).join(" ");
    if (SECRETS.some((secret) => secret && text.includes(secret))) leaks.push(method);
    orig(...args);
  };
}

let passed = 0;
let failed = 0;
function firstDiff(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return "at " + i + " " + JSON.stringify(a.slice(i, i + 24)) + " vs " + JSON.stringify(b.slice(i, i + 24));
  }
  return "length " + a.length + " vs " + b.length;
}

function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log("  ok  " + name);
  } else {
    failed++;
    console.error("  FAIL " + name + (extra ? " — " + extra : ""));
  }
}

function ownerToken() {
  return crypto.createHmac("sha256", OWNER_PASSWORD).update(SESSION_MARKER).digest("hex");
}

function request(port, { method = "GET", path: reqPath = "/", form = null, body = null, cookie = "", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    let data = null;
    const extra = { ...headers };
    if (form) {
      data = new URLSearchParams(form).toString();
      extra["Content-Type"] = "application/x-www-form-urlencoded";
    } else if (body != null) {
      data = JSON.stringify(body);
      extra["Content-Type"] = "application/json";
    }
    if (data) extra["Content-Length"] = Buffer.byteLength(data);
    if (cookie) extra.Cookie = cookie;
    const req = http.request({
      hostname: "127.0.0.1",
      port,
      method,
      path: reqPath,
      headers: extra,
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: Buffer.concat(chunks).toString("utf8"),
      }));
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

function cookieHeader(res) {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list.find((c) => c.startsWith(COOKIE_NAME + "=")) || "";
}
function cookiePair(res) {
  const line = cookieHeader(res);
  return line ? line.split(";")[0] : "";
}
function cookieFlags(res) {
  return cookieHeader(res).split(";").slice(1).map((s) => s.trim()).filter(Boolean).join("; ");
}

const PASSWORD_ONLY_HTML = `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Limehouse · Sign in</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    background: #f4f6f1; color: #1c2119; }
  .card { width: 100%; max-width: 360px; background: #fff; border: 1px solid #e2e6dc;
    border-radius: 14px; padding: 32px 28px; box-shadow: 0 8px 30px rgba(28,33,25,.06); }
  h1 { font-size: 19px; margin: 0 0 4px; }
  p.sub { margin: 0 0 22px; color: #6a766a; font-size: 13px; }
  label { display: block; font-size: 12px; font-weight: 600; color: #44503f; margin-bottom: 6px; }
  input { width: 100%; padding: 11px 12px; font-size: 15px; border: 1px solid #ccd3c6;
    border-radius: 9px; outline: none; background: #fbfcfa; }
  input:focus { border-color: #6f8f5f; box-shadow: 0 0 0 3px rgba(111,143,95,.18); }
  button { width: 100%; margin-top: 18px; padding: 11px 12px; font-size: 15px; font-weight: 600;
    color: #fff; background: #4f6b3f; border: 0; border-radius: 9px; cursor: pointer; }
  button:hover { background: #44602f; }
  .err { margin-top: 14px; font-size: 13px; color: #a3331f; background: #fbeae6;
    border: 1px solid #f0c8bf; border-radius: 8px; padding: 8px 11px; }
</style></head><body>
  <form class="card" method="POST" action="/login">
    <h1>Limehouse Dashboard</h1>
    <p class="sub">Enter the password to continue.</p>
    <input type="text" name="username" autocomplete="username" value="limehouse" hidden aria-hidden="true">
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" autofocus required>
    
    <button type="submit">Sign in</button>
  </form>
</body></html>`;

const staff = await import("../server/lib/rtcsStaff.js");

check("enabled when the env var is set", staff.staffLoginEnabled());
{
  const token = staff.staffSessionToken(SESSION_MARKER);
  check("token is stable and not the owner token", token && token === staff.staffSessionToken(SESSION_MARKER) && token !== ownerToken());
  check("staff cookie matches that token", staff.isStaffSession(token, SESSION_MARKER));
  check("owner cookie is not a staff session", !staff.isStaffSession(ownerToken(), SESSION_MARKER));
  check("equal strings match", staff.constantTimeEqual("abc", "abc"));
  check("different lengths do not match", !staff.constantTimeEqual("a", "abcdef"));
  check("different values do not match", !staff.constantTimeEqual(STAFF_PASSWORD, OWNER_PASSWORD));
}

{
  const ok = staff.authenticateStaff("  RTCS ", STAFF_PASSWORD, SESSION_MARKER, "unit-ok");
  check("username rtcs is case-insensitive and trimmed", ok.status === "ok" && ok.token === staff.staffSessionToken(SESSION_MARKER));
  const wrong = staff.authenticateStaff("rtcs", STAFF_PASSWORD + " ", SESSION_MARKER, "unit-wrong");
  check("password is not trimmed and a mismatch is rejected", wrong.status === "reject");
  const other = staff.authenticateStaff("limehouse", STAFF_PASSWORD, SESSION_MARKER, "unit-other");
  check("any other username leaves the existing login in charge", other.status === "disabled");
  const blank = staff.authenticateStaff("", STAFF_PASSWORD, SESSION_MARKER, "unit-blank");
  check("blank username leaves the existing login in charge", blank.status === "disabled");
}

{
  const key = "unit-limit";
  let last = null;
  for (let i = 0; i < staff.STAFF_FAILURE_LIMIT; i++) {
    last = staff.authenticateStaff("rtcs", "nope", SESSION_MARKER, key);
  }
  check("failures under the limit are rejects", last && last.status === "reject");
  const limited = staff.authenticateStaff("rtcs", STAFF_PASSWORD, SESSION_MARKER, key);
  check("the next attempt is limited even with the right password", limited.status === "limited");
  staff.resetStaffFailures();
}

{
  const prev = process.env.RTCS_STAFF_PASSWORD;
  process.env.RTCS_STAFF_PASSWORD = "";
  check("empty env disables staff login", !staff.staffLoginEnabled());
  check("empty env does not mint a token", staff.staffSessionToken(SESSION_MARKER) === "");
  check("empty env ignores the staff username", staff.authenticateStaff("rtcs", STAFF_PASSWORD, SESSION_MARKER, "unit-off").status === "disabled");
  delete process.env.RTCS_STAFF_PASSWORD;
  check("unset env disables staff login", !staff.staffLoginEnabled());
  check("unset env ignores the staff username", staff.authenticateStaff("rtcs", OWNER_PASSWORD, SESSION_MARKER, "unit-off2").status === "disabled");
  process.env.RTCS_STAFF_PASSWORD = prev;
  check("restoring the env re-enables staff login", staff.staffLoginEnabled());
}

staff.resetStaffFailures();

const { app, ceoViewPassword } = await import("../server/index.js");
{
  const saved = process.env.CEO_VIEW_PASSWORD;
  delete process.env.CEO_VIEW_PASSWORD;
  watch(ceoViewPassword());
  process.env.CEO_VIEW_PASSWORD = saved;
}
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const port = server.address().port;
const call = (opts) => request(port, opts);
const csrf = { "X-Requested-With": CSRF };

try {
  const pageOn = await call({ path: "/login" });
  check("sign-in page shows a username field when staff login is on", pageOn.status === 200 && pageOn.text.includes('id="username"') && pageOn.text.includes(">Username<"));
  check("sign-in page keeps the existing subtitle and no staff hint", pageOn.text.includes("Enter the password to continue.") && !/rtcs/i.test(pageOn.text) && !/staff/i.test(pageOn.text) && !pageOn.text.includes(STAFF_PASSWORD));
  const usernameTag = (pageOn.text.match(/<input id="username"[^>]*>/) || [""])[0];
  check("username field is not required, so a blank username can still submit", usernameTag.startsWith("<input") && !usernameTag.includes("required"));
  check("enabled sign-in page does not prefill a username", !pageOn.text.includes('value="limehouse"'));

  const home = await call({ path: "/" });
  check("anonymous home still redirects to sign-in", home.status === 302 && (home.headers.location === "/login"));

  const bad = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: "wrong-password" } });
  check("wrong staff password is rejected", bad.status === 401 && !cookiePair(bad));
  check("wrong staff password response does not echo it", !bad.text.includes("wrong-password"));

  const ownerAsStaff = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: OWNER_PASSWORD } });
  check("staff username does not accept the client password", ownerAsStaff.status === 401 && !cookiePair(ownerAsStaff));

  const spaced = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: STAFF_PASSWORD + " " } });
  check("staff password is not trimmed", spaced.status === 401 && !cookiePair(spaced));

  const staffRes = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: STAFF_PASSWORD } });
  const staffCookie = cookiePair(staffRes);
  check("staff login sets the staff token", staffRes.status === 302 && staffCookie === COOKIE_NAME + "=" + staff.staffSessionToken(SESSION_MARKER));
  check("staff token is not the client token", !staffCookie.endsWith(ownerToken()));
  check("staff cookie header does not contain the password", !cookieHeader(staffRes).includes(STAFF_PASSWORD));

  const ownerRes = await call({ method: "POST", path: "/login", form: { password: OWNER_PASSWORD } });
  const ownerCookie = cookiePair(ownerRes);
  check("password-only client login still works", ownerRes.status === 302 && ownerCookie === COOKIE_NAME + "=" + ownerToken());
  check("staff and client cookies use the same flags", cookieFlags(staffRes) === cookieFlags(ownerRes) && cookieFlags(ownerRes).includes("HttpOnly") && cookieFlags(ownerRes).includes("SameSite=Lax"));

  const hiddenUser = await call({ method: "POST", path: "/login", form: { username: "limehouse", password: OWNER_PASSWORD } });
  check("the password-manager username still signs in as the client", cookiePair(hiddenUser) === COOKIE_NAME + "=" + ownerToken());

  const namedOwner = await call({ method: "POST", path: "/login", form: { username: "someone", password: OWNER_PASSWORD } });
  check("a non-staff username still signs in as the client", cookiePair(namedOwner) === COOKIE_NAME + "=" + ownerToken());

  const blankUser = await call({ method: "POST", path: "/login", form: { username: "", password: OWNER_PASSWORD } });
  check("a blank username still signs in as the client", cookiePair(blankUser) === COOKIE_NAME + "=" + ownerToken());

  const blankStaffPw = await call({ method: "POST", path: "/login", form: { username: "", password: STAFF_PASSWORD } });
  check("a blank username does not accept the staff password", blankStaffPw.status === 401);

  const prior = COOKIE_NAME + "=" + ownerToken();
  const priorDash = await call({ path: "/api/dashboard", cookie: prior });
  check("a previously issued client cookie is still accepted", priorDash.status === 200, "status " + priorDash.status);
  check("that client cookie is not flagged staff", priorDash.status === 200 && !("staff" in JSON.parse(priorDash.text)));

  const staffPage = await call({ path: "/", cookie: staffCookie });
  check("staff session is served the dashboard", staffPage.status === 200 && staffPage.text.includes("LIMEHOUSE_STAFF") && !staffPage.text.includes("Enter the password to continue."));
  const ownerPage = await call({ path: "/", cookie: ownerCookie });
  check("client session is served the same shell", ownerPage.status === 200 && ownerPage.text === staffPage.text);

  const staffDash = await call({ path: "/api/dashboard", cookie: staffCookie });
  check("staff dashboard payload is flagged", staffDash.status === 200 && JSON.parse(staffDash.text).staff === true, "status " + staffDash.status);
  const ownerDash = await call({ path: "/api/dashboard", cookie: ownerCookie });
  check("client dashboard payload is not flagged", ownerDash.status === 200 && !("staff" in JSON.parse(ownerDash.text)));

  const jsx = fs.readFileSync(path.join(root, "Limehouse Revamp", "components", "var-a.jsx"), "utf8");
  const bundle = await call({ path: "/app-bundle.js", cookie: staffCookie });
  check("bundle compiles", bundle.status === 200 && bundle.text.includes("/api/view-unlock") && bundle.text.includes("LIMEHOUSE_STAFF"));
  check("bundle has no client-side password compare", !bundle.text.includes("pw ===") && !jsx.includes("pw ==="));
  {
    const saved = process.env.CEO_VIEW_PASSWORD;
    delete process.env.CEO_VIEW_PASSWORD;
    const fallback = ceoViewPassword();
    process.env.CEO_VIEW_PASSWORD = saved;
    const surfaced = [bundle.text, jsx, staffPage.text, ownerPage.text, pageOn.text, staffDash.text, ownerDash.text];
    check("view password is not sent to the browser", fallback.length > 0 && surfaced.every((text) => !text.includes(fallback)));
    const stale = await call({
      method: "POST", path: "/api/view-unlock", cookie: ownerCookie, headers: csrf,
      body: { password: fallback },
    });
    check("env override replaces the fallback password", stale.status === 401);
  }

  const ownerUnlock = await call({
    method: "POST", path: "/api/view-unlock", cookie: ownerCookie, headers: csrf,
    body: { password: VIEW_PASSWORD },
  });
  check("client can still unlock CEO View and Team Performance", ownerUnlock.status === 200 && JSON.parse(ownerUnlock.text).ok === true && !cookieHeader(ownerUnlock));
  const ownerUnlockBad = await call({
    method: "POST", path: "/api/view-unlock", cookie: ownerCookie, headers: csrf,
    body: { password: "nope" },
  });
  check("a wrong view password is still rejected", ownerUnlockBad.status === 401);
  const ownerUnlockNoHeader = await call({
    method: "POST", path: "/api/view-unlock", cookie: ownerCookie,
    body: { password: VIEW_PASSWORD },
  });
  check("view unlock still requires the request header", ownerUnlockNoHeader.status === 403);
  const staffUnlock = await call({
    method: "POST", path: "/api/view-unlock", cookie: staffCookie, headers: csrf,
    body: { password: "nope" },
  });
  check("staff session skips the view lock without a cookie", staffUnlock.status === 200 && JSON.parse(staffUnlock.text).ok === true && !cookieHeader(staffUnlock) && !staffUnlock.text.includes(VIEW_PASSWORD));
  const anonUnlock = await call({ method: "POST", path: "/api/view-unlock", headers: csrf, body: { password: VIEW_PASSWORD } });
  check("anonymous view unlock is still rejected", anonUnlock.status === 401);

  const anonDash = await call({ path: "/api/dashboard" });
  check("anonymous dashboard request is still rejected", anonDash.status === 401);

  const syncLog = await call({ path: "/api/sync-log", cookie: staffCookie });
  check("staff can open sync log", syncLog.status === 200);
  const syncStatus = await call({ path: "/api/sync-status", cookie: staffCookie });
  check("staff can open sync status", syncStatus.status === 200);

  const syncNoHeader = await call({ method: "POST", path: "/api/sync", cookie: staffCookie, body: {} });
  check("staff sync without the request header is forbidden", syncNoHeader.status === 403);
  const anonSync = await call({ method: "POST", path: "/api/sync", headers: csrf, body: {} });
  check("anonymous sync is still rejected", anonSync.status === 401);
  const sync = await call({ method: "POST", path: "/api/sync", cookie: staffCookie, headers: csrf, body: {} });
  check("staff can invoke sync with the request header", sync.status === 200 && !/unauthorized/i.test(sync.text), "status " + sync.status + " " + sync.text.slice(0, 160));

  const lsNoHeader = await call({ method: "POST", path: "/api/sync-leadsimple", cookie: staffCookie, body: {} });
  check("staff leadsimple sync without the header is forbidden", lsNoHeader.status === 403);
  const ls = await call({ method: "POST", path: "/api/sync-leadsimple", cookie: staffCookie, headers: csrf, body: {} });
  check("staff can start a leadsimple sync", ls.status === 200 && JSON.parse(ls.text).started === true);
  const ownerLs = await call({ method: "POST", path: "/api/sync-leadsimple", cookie: ownerCookie, headers: csrf, body: {} });
  check("client can still start a leadsimple sync", ownerLs.status === 200 && JSON.parse(ownerLs.text).started === true);

  const loggedOut = await call({ method: "POST", path: "/logout", cookie: staffCookie });
  check("logout still expires the session cookie", loggedOut.status === 302 && cookieHeader(loggedOut).includes("Max-Age=0"));
  const ownerAfter = await call({ path: "/api/dashboard", cookie: ownerCookie });
  check("logout does not invalidate the client session", ownerAfter.status === 200);

  process.env.RTCS_STAFF_PASSWORD = "";
  const pageOff = await call({ path: "/login" });
  check("with the env empty, the sign-in page is the password-only page", pageOff.status === 200 && pageOff.text === PASSWORD_ONLY_HTML, pageOff.text === PASSWORD_ONLY_HTML ? "" : firstDiff(pageOff.text, PASSWORD_ONLY_HTML));
  const disabledStaff = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: STAFF_PASSWORD } });
  check("with the env empty, the staff password is rejected", disabledStaff.status === 401 && !cookiePair(disabledStaff));
  const disabledOwner = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: OWNER_PASSWORD } });
  check("with the env empty, the client password still signs in", cookiePair(disabledOwner) === COOKIE_NAME + "=" + ownerToken());
  const disabledOnly = await call({ method: "POST", path: "/login", form: { password: OWNER_PASSWORD } });
  check("with the env empty, password-only login still signs in", cookiePair(disabledOnly) === COOKIE_NAME + "=" + ownerToken());
  const staffCookieWhileOff = await call({ path: "/api/dashboard", cookie: staffCookie });
  check("with the env empty, a staff cookie is no longer accepted", staffCookieWhileOff.status === 401);
  const ownerWhileOff = await call({ path: "/api/dashboard", cookie: prior });
  check("with the env empty, the client cookie is still accepted", ownerWhileOff.status === 200);

  delete process.env.CEO_VIEW_PASSWORD;
  const fallbackUnlock = await call({
    method: "POST", path: "/api/view-unlock", cookie: ownerCookie, headers: csrf,
    body: { password: ceoViewPassword() },
  });
  check("with the view env unset, the fallback password still unlocks", fallbackUnlock.status === 200);
  const fallbackRejectsOverride = await call({
    method: "POST", path: "/api/view-unlock", cookie: ownerCookie, headers: csrf,
    body: { password: VIEW_PASSWORD },
  });
  check("with the view env unset, the override password is rejected", fallbackRejectsOverride.status === 401);
  process.env.CEO_VIEW_PASSWORD = VIEW_PASSWORD;

  delete process.env.RTCS_STAFF_PASSWORD;
  const unsetStaff = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: STAFF_PASSWORD } });
  check("with the env unset, the staff password is rejected", unsetStaff.status === 401);
  const unsetOwner = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: OWNER_PASSWORD } });
  check("with the env unset, the client password still signs in", cookiePair(unsetOwner) === COOKIE_NAME + "=" + ownerToken());

  process.env.RTCS_STAFF_PASSWORD = STAFF_PASSWORD;
  const staffAgain = await call({ method: "POST", path: "/login", form: { username: "Rtcs", password: STAFF_PASSWORD } });
  check("restoring the env makes staff login work again", cookiePair(staffAgain) === COOKIE_NAME + "=" + staff.staffSessionToken(SESSION_MARKER));

  staff.resetStaffFailures();
  let limitedStatus = 0;
  for (let i = 0; i < staff.STAFF_FAILURE_LIMIT + 1; i++) {
    const res = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: "nope-" + i } });
    limitedStatus = res.status;
    if (i < staff.STAFF_FAILURE_LIMIT) {
      check("staff failure " + (i + 1) + " is a 401", res.status === 401);
    }
  }
  check("further staff failures are rate-limited", limitedStatus === 429);
  const limitedRight = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: STAFF_PASSWORD } });
  check("the right staff password stays limited", limitedRight.status === 429 && !cookiePair(limitedRight) && limitedRight.text.includes("Incorrect password. Please try again.") && limitedRight.text.includes(">Username<"));
  const ownerDuringLimit = await call({ method: "POST", path: "/login", form: { password: OWNER_PASSWORD } });
  check("client login is not rate-limited by staff failures", cookiePair(ownerDuringLimit) === COOKIE_NAME + "=" + ownerToken());

  for (let i = 0; i < 10; i++) {
    const res = await call({ method: "POST", path: "/login", form: { password: "owner-miss-" + i } });
    check("client failure " + (i + 1) + " is still a plain 401", res.status === 401);
  }
  const ownerBlocked = await call({ method: "POST", path: "/login", form: { password: OWNER_PASSWORD } });
  check("client sign-in is still limited at 10 failures", ownerBlocked.status === 429);
  staff.resetStaffFailures();
  const staffDuringOwnerLimit = await call({ method: "POST", path: "/login", form: { username: "rtcs", password: STAFF_PASSWORD } });
  check("staff login is not blocked by client failures", cookiePair(staffDuringOwnerLimit) === COOKIE_NAME + "=" + staff.staffSessionToken(SESSION_MARKER));

  check("passwords were not logged", leaks.length === 0, leaks.length + " console call(s)");
} finally {
  await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* temp dir */ }
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

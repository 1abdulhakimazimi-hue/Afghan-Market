import { createHash, randomBytes } from "node:crypto";

const base = String(process.env.QA_HTTP_URL || "").replace(/\/$/, "");
const qaKey = String(process.env.QA_HTTP_KEY || "");
if (!/^https:\/\//.test(base) || qaKey.length < 32) throw new Error("QA_HTTP_URL and QA_HTTP_KEY are required; do not print either value.");

const run = String(process.env.GITHUB_RUN_ID || Date.now());
const attempt = String(process.env.GITHUB_RUN_ATTEMPT || "1");
const email = `qa-http-${run}-${attempt}@example.invalid`;
const password = randomBytes(24).toString("base64url");
const origin = new URL(base).origin;
const results = [];
let userCookie = "";
let adminCookie = "";
let seededApp = null;

function check(condition, message) {
  if (!condition) throw new Error(message);
}
async function call(path, { method = "GET", body, cookie = "", headers = {} } = {}) {
  const h = new Headers(headers);
  h.set("x-qa-key", qaKey);
  if (cookie) h.set("Cookie", cookie);
  if (body !== undefined) h.set("Content-Type", "application/json");
  if (!["GET", "HEAD"].includes(method) && !h.has("Origin")) h.set("Origin", origin);
  const response = await fetch(base + path, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(30000),
  });
  return response;
}
async function json(response) {
  const text = await response.text();
  try { return text ? JSON.parse(text) : {}; }
  catch { throw new Error("API returned a non-JSON response."); }
}
function cookieFrom(response, name) {
  const value = response.headers.get("set-cookie") || "";
  const match = value.match(new RegExp(`(?:^|,\\s*)${name}=([^;]+)`));
  return match ? `${name}=${match[1]}` : "";
}
async function test(label, fn) {
  await fn();
  results.push(label);
  console.log("PASS:", label);
}
let cleanupError = null;
try {
  await test("HTTP runtime is connected to the isolated Neon test database", async () => {
    const r = await call("/__qa/health");
    const d = await json(r);
    check(r.status === 200 && d.ok && d.database === "neondb", "Neon test DB health check failed.");
  });

  await test("registration creates a synthetic user and secure session cookie", async () => {
    const r = await call("/api/auth/register", { method: "POST", body: { name: "QA HTTP User", email, password } });
    const d = await json(r);
    userCookie = cookieFrom(r, "afghan_user");
    check(r.status === 201 && d.ok && userCookie, "Registration or session cookie failed.");
  });

  await test("duplicate registration is rejected", async () => {
    const r = await call("/api/auth/register", { method: "POST", body: { name: "QA HTTP User", email, password } });
    check(r.status === 409, "Duplicate registration was not rejected.");
  });

  await test("login and session lookup work over HTTP", async () => {
    const r = await call("/api/auth/login", { method: "POST", body: { email, password } });
    const d = await json(r);
    userCookie = cookieFrom(r, "afghan_user");
    check(r.status === 200 && d.ok && userCookie, "Login failed.");
    const s = await call("/api/auth/session", { cookie: userCookie });
    const sd = await json(s);
    check(s.status === 200 && sd.authenticated === true && sd.user.email === email, "Authenticated session lookup failed.");
  });

  await test("logout clears the session and subsequent lookup is anonymous", async () => {
    const r = await call("/api/auth/session", { method: "DELETE", cookie: userCookie });
    check(r.status === 200, "Logout failed.");
    const s = await call("/api/auth/session");
    const d = await json(s);
    check(s.status === 200 && d.authenticated === false, "Session remained active after logout.");
  });

  await test("cross-origin registration is rejected", async () => {
    const r = await call("/api/auth/register", {
      method: "POST",
      body: { name: "Blocked QA", email: `blocked-${run}@example.invalid`, password },
      headers: { Origin: "https://attacker.invalid" },
    });
    check(r.status === 403, "Cross-origin registration was not blocked.");
  });

  const loginResponse = await call("/api/auth/login", { method: "POST", body: { email, password } });
  userCookie = cookieFrom(loginResponse, "afghan_user");
  check(loginResponse.status === 200 && userCookie, "Re-login before business workflow failed.");

  await test("business profile creation and read work", async () => {
    const r = await call("/api/submissions?business_profile=1", {
      method: "POST", cookie: userCookie,
      body: { business_name: "QA Synthetic Studio", developer_name: "QA HTTP User", contact_email: email, website_url: "https://example.invalid", description: "Synthetic profile for isolated HTTP QA." },
    });
    const d = await json(r);
    check(r.status === 200 && d.ok && d.business?.business_name === "QA Synthetic Studio", "Business profile creation failed.");
    const read = await call("/api/submissions?business_profile=1", { cookie: userCookie });
    const rd = await json(read);
    check(read.status === 200 && rd.business?.contact_email === email, "Business profile read failed.");
  });

  let submissionId = "";
  await test("developer app submission is stored as pending", async () => {
    const r = await call("/api/submissions", {
      method: "POST", cookie: userCookie,
      body: {
        name: "QA Synthetic Submission",
        description: "A synthetic application submitted only for isolated HTTP integration testing.",
        category: "ابزار",
        version: "1.0.0",
        download_url: "https://github.com/openai/example/releases/download/v1.0.0/example.apk",
      },
    });
    const d = await json(r);
    submissionId = d.submission?.id || "";
    check(r.status === 201 && d.ok && d.submission?.status === "pending" && submissionId, "App submission did not enter pending state.");
  });

  await test("admin authentication helper issues a short-lived test cookie", async () => {
    const r = await call("/__qa/admin-cookie");
    adminCookie = cookieFrom(r, "afghan_admin");
    check(r.status === 200 && adminCookie, "Could not obtain test-only admin cookie.");
  });

  let testUserId = "";
  await test("admin user list returns the synthetic account", async () => {
    const r = await call("/api/admin/users", { cookie: adminCookie });
    const d = await json(r);
    const user = (d.users || []).find(x => x.email === email);
    testUserId = user?.id || "";
    check(r.status === 200 && testUserId, "Admin user list did not return synthetic user.");
  });

  await test("admin can suspend and reactivate a user; suspension invalidates its session", async () => {
    let r = await call("/api/admin/users", { method: "PATCH", cookie: adminCookie, body: { id: testUserId, status: "suspended" } });
    check(r.status === 200, "Admin could not suspend test user.");
    let s = await call("/api/auth/session", { cookie: userCookie });
    let d = await json(s);
    check(s.status === 200 && d.authenticated === false, "Suspended account retained an authenticated session.");
    r = await call("/api/admin/users", { method: "PATCH", cookie: adminCookie, body: { id: testUserId, status: "active" } });
    check(r.status === 200, "Admin could not reactivate test user.");
  });

  await test("admin can review and approve the synthetic submission", async () => {
    const list = await call("/api/admin/submissions", { cookie: adminCookie });
    const ld = await json(list);
    check(list.status === 200 && (ld.submissions || []).some(x => x.id === submissionId), "Admin pending submissions list omitted the test submission.");
    const update = await call("/api/admin/submissions", { method: "PATCH", cookie: adminCookie, body: { id: submissionId, decision: "published", reason: "" } });
    const ud = await json(update);
    check(update.status === 200 && ud.ok && ud.app?.status === "published", "Admin approval failed.");
  });

  await test("developer dashboard API returns the submitted app", async () => {
    const r = await call("/api/submissions?my_apps=1", { cookie: userCookie });
    const d = await json(r);
    check(r.status === 200 && (d.apps || []).some(x => x.id === submissionId && x.status === "published"), "My apps did not reflect the approved submission.");
  });

  await test("unauthenticated admin access is denied", async () => {
    const r = await call("/api/admin/users");
    check(r.status === 401, "Unauthenticated admin request was not rejected.");
  });

  await test("synthetic published app and APK object are created in private test storage", async () => {
    const r = await call("/__qa/seed-app", { method: "POST", body: { owner_email: email } });
    const d = await json(r);
    seededApp = d;
    check(r.status === 200 && d.ok && d.app?.id && d.object_key?.startsWith("s3-apks/") && d.expected_bytes === 82, "Synthetic S3 APK seed failed.");
  });

  await test("review creation and review listing work over HTTP", async () => {
    const r = await call("/api/apps", { method: "POST", cookie: userCookie, body: { app_id: seededApp.app.id, rating: 5, review_text: "QA review: reliable synthetic test application." } });
    const d = await json(r);
    check(r.status === 200 && d.ok && d.review?.rating === 5, "Review creation failed.");
    const read = await call(`/api/apps?reviews=1&app_id=${encodeURIComponent(seededApp.app.id)}`);
    const rd = await json(read);
    check(read.status === 200 && (rd.reviews || []).some(x => x.rating === 5), "Review listing failed.");
  });

  let reportId = "";
  await test("report creation and admin moderation work over HTTP", async () => {
    const r = await call("/api/apps", { method: "POST", body: { type: "report", app_id: seededApp.app.id, reason: "Synthetic QA report to verify the report moderation API.", reporter_email: email } });
    const d = await json(r);
    reportId = d.report?.id || "";
    check(r.status === 201 && d.ok && reportId, "Report creation failed.");
    const list = await call("/api/admin/reports", { cookie: adminCookie });
    const ld = await json(list);
    check(list.status === 200 && (ld.reports || []).some(x => x.id === reportId), "Admin report list omitted the synthetic report.");
    const patch = await call("/api/admin/reports", { method: "PATCH", cookie: adminCookie, body: { id: reportId, status: "reviewed" } });
    const pd = await json(patch);
    check(patch.status === 200 && pd.ok && pd.report?.status === "reviewed", "Admin could not update report status.");
  });

  let fullBytes = null;
  let etag = "";
  await test("APK download API returns the full synthetic object with matching bytes", async () => {
    const r = await call(`/api/apps?download_id=${encodeURIComponent(seededApp.app.id)}`);
    fullBytes = Buffer.from(await r.arrayBuffer());
    etag = r.headers.get("etag") || "";
    const expected = Buffer.from(seededApp.expected_hex, "hex");
    check(r.status === 200 && fullBytes.equals(expected) && fullBytes.length === seededApp.expected_bytes && etag, "Full API download did not match the stored object.");
    const actualHash = createHash("sha256").update(fullBytes).digest("hex");
    const expectedHash = createHash("sha256").update(expected).digest("hex");
    check(actualHash === expectedHash, "Downloaded APK SHA-256 mismatch.");
  });

  await test("APK download API supports byte-range resume", async () => {
    const r = await call(`/api/apps?download_id=${encodeURIComponent(seededApp.app.id)}`, { headers: { Range: "bytes=0-7", "If-Range": etag } });
    const bytes = Buffer.from(await r.arrayBuffer());
    check(r.status === 206 && r.headers.get("content-range") === `bytes 0-7/${seededApp.expected_bytes}` && bytes.equals(fullBytes.subarray(0, 8)), "Range response did not match the original object.");
  });

  await test("stale If-Range safely restarts the full download", async () => {
    const r = await call(`/api/apps?download_id=${encodeURIComponent(seededApp.app.id)}`, { headers: { Range: "bytes=0-7", "If-Range": '"stale-validator"' } });
    const bytes = Buffer.from(await r.arrayBuffer());
    check(r.status === 200 && bytes.equals(fullBytes), "Stale If-Range did not restart from byte zero.");
  });

  await test("invalid byte range is rejected with HTTP 416", async () => {
    const r = await call(`/api/apps?download_id=${encodeURIComponent(seededApp.app.id)}`, { headers: { Range: "bytes=999-" } });
    check(r.status === 416, "Invalid range did not return 416.");
  });

  console.log(`HTTP QA passed: ${results.length} test groups.`);
} finally {
  try {
    const r = await call("/__qa/cleanup", { method: "POST", body: { owner_email: email } });
    const d = await json(r);
    if (r.status !== 200 || !d.ok || Number(d.remaining?.users) !== 0 || Number(d.remaining?.apps) !== 0) {
      cleanupError = new Error("Synthetic QA cleanup could not be verified.");
    } else {
      console.log("CLEANUP: synthetic user, apps, dependent rows, S3 objects and rate limits removed.");
    }
  } catch {
    cleanupError = new Error("Synthetic QA cleanup request failed.");
  }
  if (cleanupError) throw cleanupError;
}

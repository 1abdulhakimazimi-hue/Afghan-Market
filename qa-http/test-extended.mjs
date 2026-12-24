import { randomBytes, createHmac } from "node:crypto";

const base = String(process.env.QA_HTTP_URL || "").replace(/\/$/, "");
const qaKey = String(process.env.QA_HTTP_KEY || "");
const secret = String(process.env.AUTH_SECRET || "");
const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const adminPassword = String(process.env.QA_ADMIN_PASSWORD || "");
if (!/^https?:\/\//.test(base) || qaKey.length < 32 || secret.length < 32 || !adminEmail || !adminPassword) {
  throw new Error("QA_HTTP_URL, QA_HTTP_KEY, AUTH_SECRET and ADMIN_EMAIL are required; secrets are never printed.");
}
const run = String(process.env.GITHUB_RUN_ID || Date.now());
const email = "qa-http-" + run + "-extended@example.invalid";
const password = randomBytes(24).toString("base64url");
const origin = new URL(base).origin;
const results = [];
globalThis.__qaHttpTrace = [];
const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init = {}) => {
  const target = input instanceof Request ? input.url : String(input);
  const response = await originalFetch(input, init);
  try {
    const url = new URL(target, base);
    globalThis.__qaHttpTrace.push({
      method: String(init.method || (input instanceof Request ? input.method : "GET")).toUpperCase(),
      path: url.pathname,
      status: response.status
    });
  } catch {}
  return response;
};
let userCookie = "";
let adminCookie = "";
let publishedAppId = "";
let rejectedAppId = "";
let seededApp = null;
const announcementIds = [];
const adminAppIds = [];
const stagingObjectKeys = [];
const reportIds = [];
globalThis.__qaSecurityFindings = [];

function check(ok, message) { if (!ok) throw new Error(message); }
async function call(path, options = {}) {
  const method = options.method || "GET";
  const headers = new Headers(options.headers || {});
  headers.set("x-qa-key", qaKey);
  const workflowToken = String(process.env.GITHUB_TOKEN || "");
  const workflowRunId = String(process.env.QA_GITHUB_RUN_ID || "");
  const workflowRunSha = String(process.env.QA_GITHUB_RUN_SHA || "");
  if (workflowToken) headers.set("Authorization", "Bearer " + workflowToken);
  if (workflowRunId) headers.set("x-qa-run-id", workflowRunId);
  if (workflowRunSha) headers.set("x-qa-run-sha", workflowRunSha);
  if (options.cookie) headers.set("Cookie", options.cookie);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (!["GET", "HEAD"].includes(method) && !headers.has("Origin")) headers.set("Origin", origin);
  return fetch(base + path, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    redirect: "manual",
    signal: AbortSignal.timeout(30000)
  });
}
async function json(response) {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("API returned non-JSON response."); }
}
function cookieFrom(response, name) {
  const raw = response.headers.get("set-cookie") || "";
  const match = raw.match(new RegExp("(?:^|,\\s*)" + name + "=([^;]+)"));
  return match ? name + "=" + match[1] : "";
}
async function test(label, fn) {
  const traceStart = globalThis.__qaHttpTrace.length;
  try {
    await fn();
    results.push({ label, status: "PASS", http: globalThis.__qaHttpTrace.slice(traceStart) });
    console.log("PASS:", label);
  } catch (error) {
    const message = String(error?.message || error || "Unknown test failure").slice(0, 500);
    results.push({ label, status: "FAIL", error: message, http: globalThis.__qaHttpTrace.slice(traceStart) });
    console.error("FAIL:", label, message);
  }
}
function b64url(value) { return Buffer.from(JSON.stringify(value)).toString("base64url"); }
async function signed(payload, issuer, audience, issuedAt, expiresAt) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: "HS256", typ: "JWT" });
  const body = b64url({ ...payload, iss: issuer, aud: audience, iat: issuedAt === undefined ? now : issuedAt, exp: expiresAt === undefined ? now + 600 : expiresAt });
  const input = header + "." + body;
  const signature = createHmac("sha256", secret).update(input).digest("base64url");
  return input + "." + signature;
}
let cleanupError = null;
try {
  await test("HTTP runtime is connected to isolated Neon test database", async () => {
    const r = await call("/__qa/health"); const d = await json(r);
    check(r.status === 200 && d.ok && d.database === "neondb", "Neon test DB health check failed.");
  });

  await test("registration rejects malformed name, email and password", async () => {
    const cases = [
      { name: "A", email: "bad", password: "password-123" },
      { name: "Valid Name", email: "invalid-email", password: "password-123" },
      { name: "Valid Name", email: "qa-invalid-pass@example.invalid", password: "short" },
      { name: "Valid Name", email: "qa-long-pass@example.invalid", password: "x".repeat(201) }
    ];
    for (const body of cases) {
      const r = await call("/api/auth/register", { method: "POST", body });
      check(r.status === 400, "Registration accepted malformed input.");
    }
  });

  await test("login rejects malformed or overlong email and method guard rejects unsupported verb", async () => {
    const bad = await call("/api/auth/login", { method: "POST", body: { email: "bad", password: "x" } });
    const longEmail = await call("/api/auth/login", { method: "POST", body: { email: "a".repeat(250) + "@example.invalid", password: randomBytes(18).toString("base64url") } });
    const method = await call("/api/auth/register", { method: "GET" });
    check(bad.status === 400 && longEmail.status === 400 && method.status === 405, "Login validation or method guard failed.");
  });

  await test("registration creates a Secure and HttpOnly user session", async () => {
    const r = await call("/api/auth/register", { method: "POST", body: { name: "QA Extended User", email, password } });
    const d = await json(r); userCookie = cookieFrom(r, "afghan_user");
    const setCookie = r.headers.get("set-cookie") || "";
    check(r.status === 201 && d.ok && userCookie && /HttpOnly/i.test(setCookie) && /Secure/i.test(setCookie), "Registration/session cookie failed.");
  });

  await test("wrong password is rejected", async () => {
    const r = await call("/api/auth/login", { method: "POST", body: { email, password: randomBytes(18).toString("base64url") } });
    check(r.status === 401, "Wrong password was not rejected.");
  });

  await test("cross-origin registration is rejected", async () => {
    const r = await call("/api/auth/register", {
      method: "POST",
      body: { name: "Blocked User", email: "blocked-" + run + "@example.invalid", password },
      headers: { Origin: "https://attacker.invalid" }
    });
    check(r.status === 403, "Cross-origin registration was accepted.");
  });

  await test("login creates valid user session and exposes only user identity", async () => {
    const r = await call("/api/auth/login", { method: "POST", body: { email, password } });
    const d = await json(r); userCookie = cookieFrom(r, "afghan_user");
    const setCookie = r.headers.get("set-cookie") || "";
    check(r.status === 200 && d.ok && userCookie && /HttpOnly/i.test(setCookie) && /Secure/i.test(setCookie), "Login cookie failed.");
    const s = await call("/api/auth/session", { cookie: userCookie }); const sd = await json(s);
    check(s.status === 200 && sd.authenticated === true && sd.user.email === email && sd.user.role === "user", "Session identity mismatch.");
  });

  await test("tampered and expired user tokens are rejected", async () => {
    const raw = userCookie.split("=")[1] || "";
    const replacement = raw.endsWith("a") ? "b" : "a";
    const tampered = "afghan_user=" + raw.slice(0, -1) + replacement;
    const t = await call("/api/auth/session", { cookie: tampered }); const td = await json(t);
    const now = Math.floor(Date.now() / 1000);
    const expired = await signed(
      { sub: "00000000-0000-4000-8000-000000000000", role: "user", email },
      "afghan-store", "afghan-store-user", now - 120, now - 60
    );
    const e = await call("/api/auth/session", { cookie: "afghan_user=" + encodeURIComponent(expired) }); const ed = await json(e);
    check(t.status === 200 && td.authenticated === false && e.status === 200 && ed.authenticated === false, "Tampered or expired token was accepted.");
  });

  await test("logout clears browser cookie and checks copied-token revocation", async () => {
    const cross = await call("/api/auth/session", { method: "DELETE", cookie: userCookie, headers: { Origin: "https://attacker.invalid" } });
    check(cross.status === 403, "Cross-origin logout was accepted.");
    const copiedCookie = userCookie;
    const r = await call("/api/auth/session", { method: "DELETE", cookie: userCookie });
    check(r.status === 200 && /Max-Age=0/i.test(r.headers.get("set-cookie") || ""), "Logout cookie was not cleared.");
    const s = await call("/api/auth/session", { cookie: userCookie }); const d = await json(s);
    check(s.status === 200 && d.authenticated === false, "Logout did not clear browser session.");
    const replay = await call("/api/auth/session", { cookie: copiedCookie }); const replayData = await json(replay);
    const protectedReplay = await call("/api/submissions?my_apps=1", { cookie: copiedCookie });
    check(replay.status === 200 && replayData.authenticated === false && protectedReplay.status === 401, "Copied user JWT remained valid after logout.");
    const again = await call("/api/auth/login", { method: "POST", body: { email, password } });
    userCookie = cookieFrom(again, "afghan_user");
    check(again.status === 200 && userCookie, "Re-login failed.");
  });

  await test("business profile rejects HTTP website and accepts HTTPS", async () => {
    const bad = await call("/api/submissions?business_profile=1", {
      method: "POST", cookie: userCookie,
      body: { business_name: "QA Extended", developer_name: "QA Extended", contact_email: email, website_url: "http://127.0.0.1/admin", description: "Invalid URL check." }
    });
    check(bad.status === 400, "Business profile accepted HTTP website URL.");
    const good = await call("/api/submissions?business_profile=1", {
      method: "POST", cookie: userCookie,
      body: { business_name: "QA Extended Studio", developer_name: "QA Extended User", contact_email: email, website_url: "https://example.invalid", description: "Synthetic profile for isolated API security QA." }
    });
    const gd = await json(good);
    check(good.status === 200 && gd.ok && gd.business && gd.business.status === "active", "Business profile creation failed.");
    const read = await call("/api/submissions?business_profile=1", { cookie: userCookie }); const rd = await json(read);
    check(read.status === 200 && rd.business && rd.business.contact_email === email, "Business profile read failed.");
  });

  await test("submission validation rejects category, unsafe release, icon and screenshot URLs", async () => {
    const template = {
      name: "QA Invalid App",
      description: "A sufficiently long synthetic description.",
      category: "unknown",
      version: "1.0",
      download_url: "https://github.com/example/example/releases/download/v1/app.apk"
    };
    const cases = [
      template,
      { ...template, category: "ابزار", download_url: "http://127.0.0.1/private.apk" },
      { ...template, category: "ابزار", icon_url: "http://example.invalid/icon.png" },
      { ...template, category: "ابزار", screenshot_1: "http://example.invalid/image.png" }
    ];
    for (const body of cases) {
      const r = await call("/api/submissions", { method: "POST", cookie: userCookie, body });
      check(r.status === 400, "Submission accepted invalid field or URL.");
    }
  });

  await test("valid developer submission enters pending review", async () => {
    const r = await call("/api/submissions", {
      method: "POST", cookie: userCookie,
      body: {
        name: "QA Extended Published App",
        description: "A synthetic application used for expanded isolated HTTP testing.",
        category: "ابزار", version: "1.0.0",
        download_url: "https://github.com/openai/example/releases/download/v1.0.0/example.apk"
      }
    });
    const d = await json(r); publishedAppId = d.submission ? d.submission.id : "";
    check(r.status === 201 && d.ok && d.submission.status === "pending" && publishedAppId, "Valid submission did not enter pending state.");
  });

  await test("real admin login creates an eight-hour secure session", async () => {
    const anonymous = await call("/api/admin/session");
    const shortPassword = await call("/api/admin/session", { method: "POST", body: { action: "login", email: adminEmail, password: "short" } });
    const cross = await call("/api/admin/session", { method: "POST", body: { action: "login", email: adminEmail, password: adminPassword }, headers: { Origin: "https://attacker.invalid" } });
    const wrong = await call("/api/admin/session", { method: "POST", body: { action: "login", email: "wrong-" + run + "@example.invalid", password: adminPassword } });
    check(anonymous.status === 401 && shortPassword.status === 400 && cross.status === 403 && wrong.status === 401, "Admin session access, password length, origin or credential guard failed.");
    const r = await call("/api/admin/session", {
      method: "POST",
      body: { action: "login", email: adminEmail, password: adminPassword }
    });
    const d = await json(r);
    adminCookie = cookieFrom(r, "afghan_admin");
    const setCookie = r.headers.get("set-cookie") || "";
    check(r.status === 200 && d.ok && adminCookie && /HttpOnly/i.test(setCookie) && /Secure/i.test(setCookie) && /Max-Age=28800/i.test(setCookie), "Real admin login or cookie flags failed.");
    const session = await call("/api/admin/session", { cookie: adminCookie });
    const sd = await json(session);
    check(session.status === 200 && sd.authenticated === true && sd.email === adminEmail, "Admin session lookup failed.");
  });

  await test("admin endpoints reject ordinary user session", async () => {
    const paths = ["/api/admin/users", "/api/admin/submissions", "/api/admin/reports", "/api/admin/apps", "/api/admin/overview", "/api/admin/settings", "/api/admin/session", "/api/apps?announcements=1&admin=1"];
    for (const path of paths) {
      const r = await call(path, { cookie: userCookie });
      check(r.status === 401, "Ordinary user accessed admin endpoint: " + path);
    }
  });

  await test("admin token rejects wrong email and wrong role", async () => {
    const wrongEmail = await signed({ role: "admin", email: "not-configured@example.invalid" }, "afghan-store", "afghan-store-admin");
    const wrongRole = await signed({ role: "user", email: adminEmail }, "afghan-store", "afghan-store-admin");
    const a = await call("/api/admin/users", { cookie: "afghan_admin=" + encodeURIComponent(wrongEmail) });
    const b = await call("/api/admin/users", { cookie: "afghan_admin=" + encodeURIComponent(wrongRole) });
    check(a.status === 401 && b.status === 401, "Forged admin identity or role was accepted.");
  });

  await test("admin cookie cannot be reused as a user session", async () => {
    const s = await call("/api/auth/session", { cookie: adminCookie }); const sd = await json(s);
    const sub = await call("/api/submissions?my_apps=1", { cookie: adminCookie });
    check(s.status === 200 && sd.authenticated === false && sub.status === 401, "Admin cookie was accepted as a user session.");
  });

  await test("admin overview and settings APIs enforce role and validate settings", async () => {
    const overview = await call("/api/admin/overview", { cookie: adminCookie });
    const od = await json(overview);
    check(overview.status === 200 && od.stats && Number.isFinite(Number(od.stats.total_apps)), "Admin overview failed.");
    const settings = await call("/api/admin/settings", { cookie: adminCookie });
    const sd = await json(settings);
    check(settings.status === 200 && sd.settings && sd.settings.default_language, "Admin settings read failed.");
    const invalid = await call("/api/admin/settings", {
      method: "POST", cookie: adminCookie,
      body: { store_name: "QA Store", default_language: "fa", support_email: "not-an-email", max_apk_mb: 300, user_reports_enabled: true }
    });
    const cross = await call("/api/admin/settings", {
      method: "POST", cookie: adminCookie,
      body: { store_name: "QA Store", default_language: "fa", support_email: "", max_apk_mb: 300, user_reports_enabled: true },
      headers: { Origin: "https://attacker.invalid" }
    });
    check(invalid.status === 400 && cross.status === 403, "Settings accepted invalid input or cross-origin write.");
    const saved = await call("/api/admin/settings", {
      method: "POST", cookie: adminCookie,
      body: {
        store_name: sd.settings.store_name || "افغان مارکت",
        default_language: sd.settings.default_language || "fa",
        support_email: sd.settings.support_email || "",
        max_apk_mb: sd.settings.max_apk_mb || 300,
        user_reports_enabled: sd.settings.user_reports_enabled !== false
      }
    });
    const sv = await json(saved);
    check(saved.status === 200 && sv.ok && sv.settings.default_language, "Valid settings update failed.");
  });

  await test("admin user suspension blocks access and reactivation restores it", async () => {
    const list = await call("/api/admin/users", { cookie: adminCookie });
    const ld = await json(list);
    const target = (ld.users || []).find(x => x.email === email);
    check(list.status === 200 && target && target.id, "Admin user list omitted QA user.");
    const suspended = await call("/api/admin/users", {
      method: "PATCH", cookie: adminCookie, body: { id: target.id, status: "suspended" }
    });
    const session = await call("/api/auth/session", { cookie: userCookie });
    const sd = await json(session);
    const access = await call("/api/submissions?my_apps=1", { cookie: userCookie });
    check(suspended.status === 200 && session.status === 200 && sd.authenticated === false && [401, 403].includes(access.status), "Suspended user retained access.");
    const active = await call("/api/admin/users", {
      method: "PATCH", cookie: adminCookie, body: { id: target.id, status: "active" }
    });
    const restoredOld = await call("/api/auth/session", { cookie: userCookie });
    const oldData = await json(restoredOld);
    check(active.status === 200 && restoredOld.status === 200 && oldData.authenticated === false, "Suspended user's old session was not permanently revoked.");
    const freshLogin = await call("/api/auth/login", { method: "POST", body: { email, password } });
    userCookie = cookieFrom(freshLogin, "afghan_user");
    const restored = await call("/api/auth/session", { cookie: userCookie });
    const rd = await json(restored);
    check(freshLogin.status === 200 && userCookie && restored.status === 200 && rd.authenticated === true, "Reactivated user could not create a fresh session.");
  });

  await test("admin apps list and update routes enforce role and state changes", async () => {
    const seed = await call("/__qa/seed-app", { method: "POST", body: { owner_email: email } });
    seededApp = await json(seed);
    check(seed.status === 200 && seededApp.ok && seededApp.app && seededApp.app.id, "Could not seed a synthetic app for admin API tests.");
    const list = await call("/api/admin/apps", { cookie: adminCookie });
    const ld = await json(list);
    check(list.status === 200 && (ld.apps || []).some(x => x.id === seededApp.app.id), "Admin app list omitted seeded app.");
    const badId = await call("/api/admin/apps", { method: "PATCH", cookie: adminCookie, body: { id: "bad", status: "suspended" } });
    const badStatus = await call("/api/admin/apps", { method: "PATCH", cookie: adminCookie, body: { id: seededApp.app.id, status: "deleted" } });
    const badUrl = await call("/api/admin/apps", { method: "PATCH", cookie: adminCookie, body: { id: seededApp.app.id, download_url: "http://127.0.0.1/private.apk" } });
    const cross = await call("/api/admin/apps", { method: "PATCH", cookie: adminCookie, body: { id: seededApp.app.id, status: "suspended" }, headers: { Origin: "https://attacker.invalid" } });
    const badObject = await call("/api/admin/apps", { method: "POST", cookie: adminCookie, body: { name: "Bad", category: "ابزار", version: "1", object_key: "apks/../escape.apk" } });
    const wrongMethod = await call("/api/admin/apps", { method: "PUT", cookie: adminCookie });
    const blobAnonymous = await call("/api/admin/apps", {
      method: "POST", body: { type: "blob.generate-client-token", pathname: "apks/anonymous.apk" }
    });
    const blobCross = await call("/api/admin/apps", {
      method: "POST", cookie: adminCookie,
      body: { type: "blob.generate-client-token", pathname: "apks/cross-origin.apk" },
      headers: { Origin: "https://attacker.invalid" }
    });
    const blobBadPath = await call("/api/admin/apps", {
      method: "POST", cookie: adminCookie,
      body: { type: "blob.generate-client-token", pathname: "../escape.apk" }
    });
    check(badId.status === 400 && badStatus.status === 400 && badUrl.status === 400 && badObject.status === 400 &&
      cross.status === 403 && wrongMethod.status === 405 && blobAnonymous.status === 401 &&
      blobCross.status === 403 && blobBadPath.status === 400,
      "Admin app validation, Blob authorization/path guard or origin/method guard failed.");
    const created = await call("/api/admin/apps", {
      method: "POST", cookie: adminCookie,
      body: {
        name: "QA HTTP Extended Admin Release",
        description: "Synthetic admin-created app for isolated API testing.",
        category: "ابزار", version: "1.0.0",
        download_url: "https://github.com/openai/example/releases/download/v1.0.0/admin.apk"
      }
    });
    const createdData = await json(created);
    if (createdData.app && createdData.app.id) adminAppIds.push(createdData.app.id);
    check(created.status === 201 && createdData.ok && createdData.app.status === "published", "Admin GitHub release app creation failed.");
    const suspended = await call("/api/admin/apps", { method: "PATCH", cookie: adminCookie, body: { id: seededApp.app.id, status: "suspended" } });
    const publicHidden = await call("/api/apps?app_id=" + encodeURIComponent(seededApp.app.id));
    const restored = await call("/api/admin/apps", { method: "PATCH", cookie: adminCookie, body: { id: seededApp.app.id, status: "published" } });
    const publicVisible = await call("/api/apps?app_id=" + encodeURIComponent(seededApp.app.id));
    check(suspended.status === 200 && publicHidden.status === 404 && restored.status === 200 && publicVisible.status === 200, "Admin app suspend/restore state did not propagate.");
  });

  await test("admin S3 upload creation, real PUT and finalize flow work", async () => {
    const invalid = await call("/api/admin/apps", {
      method: "POST", cookie: adminCookie,
      body: { type: "s3.create-upload", filename: "../invalid.apk" }
    });
    const cross = await call("/api/admin/apps", {
      method: "POST", cookie: adminCookie,
      body: { type: "s3.create-upload", filename: "blocked.apk" },
      headers: { Origin: "https://attacker.invalid" }
    });
    check(invalid.status === 400 && cross.status === 403, "S3 upload accepted unsafe filename or cross-origin request.");
    const create = await call("/api/admin/apps", {
      method: "POST", cookie: adminCookie,
      body: { type: "s3.create-upload", filename: "qa-extended-upload.apk" }
    });
    const cd = await json(create);
    const objectKey = cd.object_key || "";
    if (objectKey) stagingObjectKeys.push(objectKey);
    check(create.status === 200 && cd.upload_url && objectKey.startsWith("s3-staging/") && cd.headers, "Admin S3 upload URL creation failed: " + JSON.stringify(cd));
    const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00, 0x00]);
    const upload = await fetch(cd.upload_url, { method: "PUT", headers: cd.headers, body: bytes, signal: AbortSignal.timeout(30000) });
    const uploadBody = await upload.text();
    const uploadRequestId = upload.headers.get("x-amz-request-id") || upload.headers.get("x-amz-id-2") || "";
    check(upload.status === 200, `Real S3 staging PUT failed: HTTP ${upload.status}; request-id=${uploadRequestId}; body=${uploadBody.slice(0, 1200)}`);
    const finalize = await call("/api/admin/apps", {
      method: "POST", cookie: adminCookie,
      body: {
        type: "s3.finalize-upload", object_key: objectKey,
        name: "QA HTTP Extended Admin Upload",
        description: "Synthetic APK header uploaded and finalized in isolated private storage.",
        category: "ابزار", version: "1.0.0"
      }
    });
    const fd = await json(finalize);
    if (fd.app && fd.app.id) adminAppIds.push(fd.app.id);
    check(finalize.status === 201 && fd.ok && fd.app && fd.app.status === "published" && fd.integrity_verified === true && fd.verified_bytes === bytes.length && /^[a-f0-9]{64}$/.test(fd.content_sha256 || ""), "Admin S3 finalize did not publish and verify the exact uploaded file content.");
  });

  await test("admin can approve pending app", async () => {
    const list = await call("/api/admin/submissions", { cookie: adminCookie }); const ld = await json(list);
    check(list.status === 200 && (ld.submissions || []).some(x => x.id === publishedAppId), "Pending list omitted submitted app.");
    const r = await call("/api/admin/submissions", {
      method: "PATCH", cookie: adminCookie,
      body: { id: publishedAppId, decision: "published", reason: "" }
    });
    const d = await json(r);
    check(r.status === 200 && d.ok && d.app.status === "published", "Admin could not approve app.");
  });

  await test("public app listing supports search, category, sort and pagination", async () => {
    const queries = ["", "?q=QA%20Extended", "?category=%D8%A7%D8%A8%D8%B2%D8%A7%D8%B1", "?sort=popular&limit=1&offset=0", "?sort=rating&limit=10"];
    for (const query of queries) {
      const r = await call("/api/apps" + query); const d = await json(r);
      check(r.status === 200 && Array.isArray(d.apps), "Public app listing failed.");
      if (query.includes("q=")) check(d.apps.some(x => x.id === publishedAppId), "Search omitted synthetic published app.");
      if (query.includes("category=")) check(d.apps.some(x => x.id === publishedAppId), "Category filter omitted synthetic app.");
    }
    const all = await call("/api/apps"); const data = await json(all);
    check(!data.apps.some(x => x.id === rejectedAppId), "Public list exposed rejected app.");
  });

  await test("public app detail validates IDs and returns only published app", async () => {
    const r = await call("/api/apps?app_id=" + encodeURIComponent(publishedAppId)); const d = await json(r);
    const invalid = await call("/api/apps?app_id=not-a-uuid");
    const missing = await call("/api/apps?app_id=00000000-0000-4000-8000-000000000000");
    check(r.status === 200 && d.app && d.app.id === publishedAppId && invalid.status === 400 && missing.status === 404, "Public detail validation failed.");
  });

  await test("admin rejection requires reason, validates decision and blocks cross-origin request", async () => {
    const create = await call("/api/submissions", {
      method: "POST", cookie: userCookie,
      body: {
        name: "QA Extended Rejection",
        description: "This synthetic app will be rejected in QA.",
        category: "ابزار", version: "1.0.0",
        download_url: "https://github.com/openai/example/releases/download/v1.0.0/reject.apk"
      }
    });
    const cd = await json(create); rejectedAppId = cd.submission ? cd.submission.id : "";
    check(create.status === 201 && rejectedAppId, "Could not create pending rejection test app.");
    const badDecision = await call("/api/admin/submissions", {
      method: "PATCH", cookie: adminCookie,
      body: { id: rejectedAppId, decision: "delete", reason: "bad" }
    });
    const noReason = await call("/api/admin/submissions", {
      method: "PATCH", cookie: adminCookie,
      body: { id: rejectedAppId, decision: "rejected", reason: "" }
    });
    const cross = await call("/api/admin/submissions", {
      method: "PATCH", cookie: adminCookie,
      body: { id: rejectedAppId, decision: "rejected", reason: "QA rejection reason." },
      headers: { Origin: "https://attacker.invalid" }
    });
    check(badDecision.status === 400 && noReason.status === 400 && cross.status === 403, "Invalid or cross-origin decision was accepted.");
    const reject = await call("/api/admin/submissions", {
      method: "PATCH", cookie: adminCookie,
      body: { id: rejectedAppId, decision: "rejected", reason: "Rejected by isolated QA test." }
    });
    const rd = await json(reject);
    check(reject.status === 200 && rd.ok && rd.app.status === "rejected", "Admin rejection failed.");
    const detail = await call("/api/apps?app_id=" + encodeURIComponent(rejectedAppId));
    const list = await call("/api/apps"); const ld = await json(list);
    const mine = await call("/api/submissions?my_apps=1", { cookie: userCookie }); const md = await json(mine);
    check(detail.status === 404 && !ld.apps.some(x => x.id === rejectedAppId) && mine.status === 200 && md.apps.some(x => x.id === rejectedAppId && x.status === "rejected"), "Rejected app visibility/status is incorrect.");
  });

  await test("admin announcement creation and public/admin listing work", async () => {
    const userPost = await call("/api/apps", {
      method: "POST", cookie: userCookie,
      body: { type: "announcement", title: "Not Allowed", body: "Ordinary user must not create announcement." }
    });
    const invalid = await call("/api/apps", {
      method: "POST", cookie: adminCookie,
      body: { type: "announcement", title: "x", body: "x" }
    });
    const cross = await call("/api/apps", {
      method: "POST", cookie: adminCookie,
      body: { type: "announcement", title: "QA HTTP Extended blocked", body: "Cross origin test." },
      headers: { Origin: "https://attacker.invalid" }
    });
    check(userPost.status === 401 && invalid.status === 400 && cross.status === 403, "Announcement role/input/origin guard failed.");
    const title = "QA HTTP Extended " + run;
    const create = await call("/api/apps", {
      method: "POST", cookie: adminCookie,
      body: { type: "announcement", title, body: "Synthetic public notice for isolated QA only." }
    });
    const cd = await json(create); const announcementId = cd.announcement ? cd.announcement.id : "";
    if (announcementId) announcementIds.push(announcementId);
    check(create.status === 201 && cd.ok && announcementId && cd.announcement.published === true, "Admin announcement creation failed.");
    const adminList = await call("/api/apps?announcements=1&admin=1", { cookie: adminCookie }); const ad = await json(adminList);
    const publicList = await call("/api/apps?announcements=1"); const pd = await json(publicList);
    const forbidden = await call("/api/apps?announcements=1&admin=1", { cookie: userCookie });
    check(adminList.status === 200 && ad.announcements.some(x => x.id === announcementId) &&
      publicList.status === 200 && pd.announcements.some(x => x.id === announcementId) &&
      forbidden.status === 401, "Announcement visibility or access control failed.");
  });

  await test("review and report APIs reject malformed IDs, ratings, reasons and emails", async () => {
    const invalidReviews = await call("/api/apps?reviews=1&app_id=bad");
    const invalidRating = await call("/api/apps", {
      method: "POST", cookie: userCookie,
      body: { app_id: publishedAppId, rating: 0, review_text: "Invalid rating." }
    });
    const invalidReportId = await call("/api/apps", {
      method: "POST",
      body: { type: "report", app_id: "bad", reason: "This reason is sufficiently long." }
    });
    const shortReport = await call("/api/apps", {
      method: "POST",
      body: { type: "report", app_id: publishedAppId, reason: "short" }
    });
    const badEmail = await call("/api/apps", {
      method: "POST",
      body: { type: "report", app_id: publishedAppId, reason: "A valid enough report reason.", reporter_email: "not-an-email" }
    });
    check(invalidReviews.status === 400 && invalidRating.status === 400 &&
      invalidReportId.status === 400 && shortReport.status === 400 && badEmail.status === 400,
      "Review/report validation accepted malformed values.");
  });

  await test("admin user status rejects malformed IDs/status, blocks cross-origin updates and enforces 429", async () => {
    const invalid = await call("/api/admin/users", {
      method: "PATCH", cookie: adminCookie, body: { id: "bad", status: "admin" }
    });
    const cross = await call("/api/admin/users", {
      method: "PATCH", cookie: adminCookie,
      body: { id: "00000000-0000-4000-8000-000000000000", status: "suspended" },
      headers: { Origin: "https://attacker.invalid" }
    });
    const method = await call("/api/apps", { method: "PUT", body: {} });
    const list = await call("/api/admin/users", { cookie: adminCookie });
    const listData = await json(list);
    const target = (listData.users || []).find(x => x.email === email);
    check(invalid.status === 400 && cross.status === 403 && method.status === 405 && list.status === 200 && target?.id,
      "Admin update, cross-origin guard, method guard or QA user lookup failed.");
    for (let i = 0; i < 9; i++) {
      const allowed = await call("/api/admin/users", {
        method: "PATCH", cookie: adminCookie, body: { id: target.id, status: "active" }
      });
      check(allowed.status === 200, "Admin user mutation was blocked before twelve requests.");
    }
    const blocked = await call("/api/admin/users", {
      method: "PATCH", cookie: adminCookie, body: { id: target.id, status: "active" }
    });
    const blockedData = await json(blocked);
    check(blocked.status === 429 && Number(blockedData.retry_after) > 0,
      "Admin user mutation rate limit did not return HTTP 429.");
  });

  await test("login rate limit returns 429 after six failures", async () => {
    const target = "qa-nonexistent-" + run + "@example.invalid";
    const loginRateIp = [198, 51, 100, 10 + (randomBytes(1)[0] % 200)].join(".");
    for (let i = 0; i < 6; i++) {
      const r = await call("/api/auth/login", {
        method: "POST",
        body: { email: target, password: randomBytes(18).toString("base64url") },
        headers: { "x-real-ip": loginRateIp }
      });
      check(r.status === 401, "Login was blocked before six failed attempts.");
    }
    const blocked = await call("/api/auth/login", {
      method: "POST",
      body: { email: target, password: randomBytes(18).toString("base64url") },
      headers: { "x-real-ip": loginRateIp }
    });
    const d = await json(blocked);
    check(blocked.status === 429 && Number(d.retry_after) > 0, "Login limit did not return 429.");
  });

  await test("registration rate limit returns 429 after six duplicate attempts", async () => {
    for (let i = 0; i < 6; i++) {
      const r = await call("/api/auth/register", {
        method: "POST",
        body: { name: "QA Duplicate", email, password },
        headers: { "x-real-ip": "198.51.100.72" }
      });
      check(r.status === 409, "Duplicate registration should return 409 before rate limit.");
    }
    const blocked = await call("/api/auth/register", {
      method: "POST",
      body: { name: "QA Duplicate", email, password },
      headers: { "x-real-ip": "198.51.100.72" }
    });
    const d = await json(blocked);
    check(blocked.status === 429 && Number(d.retry_after) > 0, "Registration limit did not return 429.");
  });

  await test("submission rate limit returns 429", async () => {
    let blocked = false;
    for (let i = 0; i < 12; i++) {
      const r = await call("/api/submissions", {
        method: "POST", cookie: userCookie,
        body: { name: "x", category: "invalid", version: "", download_url: "http://127.0.0.1/a.apk" }
      });
      if (r.status === 429) { blocked = true; break; }
      check(r.status === 400, "Invalid submission did not return 400 before rate limit.");
    }
    check(blocked, "Submission limit did not return 429.");
  });

  await test("review rate limit returns 429", async () => {
    let blocked = false;
    for (let i = 0; i < 12; i++) {
      const r = await call("/api/apps", {
        method: "POST", cookie: userCookie,
        body: { app_id: publishedAppId, rating: 0, review_text: "Invalid rating for rate-limit test." }
      });
      if (r.status === 429) { blocked = true; break; }
      check(r.status === 400, "Invalid review did not return 400 before rate limit.");
    }
    check(blocked, "Review limit did not return 429.");
  });

  await test("report rate limit returns 429 after five reports", async () => {
    for (let i = 0; i < 5; i++) {
      const r = await call("/api/apps", {
        method: "POST",
        headers: { "x-real-ip": "198.51.100.73" },
        body: { type: "report", app_id: publishedAppId, reason: "Synthetic report number " + (i + 1) + " for rate limit.", reporter_email: email }
      });
      const reportData = await json(r);
      if (reportData.report && reportData.report.id) reportIds.push(reportData.report.id);
      check(r.status === 201 && reportData.report && reportData.report.id, "Report was blocked before five requests or omitted its ID.");
    }
    const adminReports = await call("/api/admin/reports", { cookie: adminCookie });
    const reportList = await json(adminReports);
    const reportId = reportIds[0] || "";
    const badStatus = await call("/api/admin/reports", { method: "PATCH", cookie: adminCookie, body: { id: reportId, status: "deleted" } });
    const cross = await call("/api/admin/reports", { method: "PATCH", cookie: adminCookie, body: { id: reportId, status: "reviewed" }, headers: { Origin: "https://attacker.invalid" } });
    const updated = await call("/api/admin/reports", { method: "PATCH", cookie: adminCookie, body: { id: reportId, status: "reviewed" } });
    const updatedData = await json(updated);
    check(adminReports.status === 200 && (reportList.reports || []).some(x => x.id === reportId) && badStatus.status === 400 && cross.status === 403 && updated.status === 200 && updatedData.report.status === "reviewed", "Admin report listing or status validation failed.");
    const blocked = await call("/api/apps", {
      method: "POST",
      headers: { "x-real-ip": "198.51.100.73" },
      body: { type: "report", app_id: publishedAppId, reason: "Synthetic sixth report for rate limit.", reporter_email: email }
    });
    const d = await json(blocked);
    check(blocked.status === 429 && Number(d.retry_after) > 0, "Report limit did not return 429.");
  });

  await test("download rate limit returns 429 after thirty requests", async () => {
    const missingId = "00000000-0000-4000-8000-000000000000";
    for (let i = 0; i < 30; i++) {
      const r = await call("/api/apps?download_id=" + missingId, {
        headers: { "x-real-ip": "198.51.100.74" }
      });
      check(r.status === 404, "Download was blocked before thirty attempts.");
    }
    const blocked = await call("/api/apps?download_id=" + missingId, {
      headers: { "x-real-ip": "198.51.100.74" }
    });
    const d = await json(blocked);
    check(blocked.status === 429 && Number(d.retry_after) > 0, "Download limit did not return 429.");
  });

  await test("admin login rate limit returns 429 after five account attempts and logout is checked", async () => {
    const copiedCookie = adminCookie;
    const ip = [198, 51, 100, 10 + (randomBytes(1)[0] % 200)].join(".");
    for (let i = 0; i < 3; i++) {
      const r = await call("/api/admin/session", {
        method: "POST",
        body: { action: "login", email: adminEmail, password: randomBytes(18).toString("base64url") },
        headers: { "x-real-ip": ip }
      });
      check(r.status === 401, "Admin login was blocked before account limit.");
    }
    const blocked = await call("/api/admin/session", {
      method: "POST",
      body: { action: "login", email: adminEmail, password: randomBytes(18).toString("base64url") },
      headers: { "x-real-ip": ip }
    });
    const bd = await json(blocked);
    check(blocked.status === 429 && Number(bd.retry_after) > 0, "Admin login limit did not return 429.");
    const logout = await call("/api/admin/session", { method: "POST", cookie: adminCookie, body: { action: "logout" } });
    check(logout.status === 200 && /Max-Age=0/i.test(logout.headers.get("set-cookie") || ""), "Admin logout did not clear cookie.");
    const anon = await call("/api/admin/session");
    const replay = await call("/api/admin/session", { cookie: copiedCookie });
    const rd = await json(replay);
    const protectedReplay = await call("/api/admin/users", { cookie: copiedCookie });
    check(anon.status === 401 && replay.status === 401 && rd.authenticated === false && protectedReplay.status === 401, "Copied admin JWT remained valid after logout.");
  });

  console.log("Extended HTTP QA passed: " + results.length + " test groups.");
} finally {
  globalThis.__qaTestsHttpTraceEnd = globalThis.__qaHttpTrace.length;
  try {
    const r = await call("/__qa/cleanup", {
      method: "POST",
      body: { owner_email: email, announcement_ids: announcementIds, admin_app_ids: adminAppIds, staging_object_keys: stagingObjectKeys }
    });
    const d = await json(r);
    if (r.status !== 200 || !d.ok || Number(d.remaining && d.remaining.users) !== 0 || Number(d.remaining && d.remaining.apps) !== 0 || Number(d.remaining && d.remaining.admin_apps) !== 0) {
      cleanupError = new Error("Extended QA cleanup could not be verified.");
    } else {
      console.log("CLEANUP: extended QA users, apps, reports, announcements, S3 objects and rate limits cleaned.");
    }
  } catch {
    cleanupError = new Error("Extended QA cleanup request failed.");
  }
  if (cleanupError) console.error("CLEANUP FAIL:", cleanupError.message);
  globalThis.__qaCleanupHttpTrace = globalThis.__qaHttpTrace.slice(globalThis.__qaTestsHttpTraceEnd || 0);
  globalThis.fetch = originalFetch;
}
const findings = Array.isArray(globalThis.__qaSecurityFindings) ? globalThis.__qaSecurityFindings.map(String) : [];
globalThis.__qaExtendedResults = results;
globalThis.__qaCleanupStatus = cleanupError
  ? { status: "FAIL", error: cleanupError.message }
  : { status: "PASS" };
globalThis.__qaSecurityFindingsResult = findings;
globalThis.__qaExtendedSummary = {
  total: results.length,
  passed: results.filter(x => x.status === "PASS").length,
  failed: results.filter(x => x.status === "FAIL").length,
  securityFindings: findings.length,
  cleanup: globalThis.__qaCleanupStatus.status
};
console.log("Extended HTTP QA summary:", JSON.stringify(globalThis.__qaExtendedSummary));

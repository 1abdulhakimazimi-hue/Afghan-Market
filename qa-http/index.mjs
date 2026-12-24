import { Writable } from "node:stream";
import { finished } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { SignJWT } from "jose";
import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

import register from "../api/auth/register.js";
import login from "../api/auth/login.js";
import session from "../api/auth/session.js";
import submissions from "../api/submissions.js";
import apps from "../api/apps.js";
import adminUsers from "../api/admin/users.js";
import adminSubmissions from "../api/admin/submissions.js";
import adminReports from "../api/admin/reports.js";
import adminApps from "../api/admin/apps.js";
import adminOverview from "../api/admin/overview.js";
import adminSession from "../api/admin/session.js";
import adminSettings from "../api/admin/settings.js";

const routes = new Map([
  ["/api/auth/register", register],
  ["/api/auth/login", login],
  ["/api/auth/session", session],
  ["/api/submissions", submissions],
  ["/api/apps", apps],
  ["/api/admin/users", adminUsers],
  ["/api/admin/submissions", adminSubmissions],
  ["/api/admin/reports", adminReports],
  ["/api/admin/apps", adminApps],
  ["/api/admin/overview", adminOverview],
  ["/api/admin/session", adminSession],
  ["/api/admin/settings", adminSettings],
]);

function database() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("test database connection is missing");
  return neon(url);
}
function s3() {
  const endpoint = process.env.S3_ENDPOINT || process.env.AWS_ENDPOINT_URL_S3;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey || !process.env.S3_BUCKET) throw new Error("test storage configuration is missing");
  return new S3Client({ region: process.env.S3_REGION || process.env.AWS_REGION || "us-east-2", endpoint, forcePathStyle: true, requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED", credentials: { accessKeyId, secretAccessKey } });
}
function responseCapture() {
  const headers = new Map();
  let streaming = false;
  const res = new Writable({
    write(chunk, encoding, callback) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      callback();
    }
  });
  const chunks = [];
  res.statusCode = 200;
  res.setHeader = (name, value) => { headers.set(String(name).toLowerCase(), String(value)); return res; };
  res.getHeader = name => headers.get(String(name).toLowerCase());
  res.status = code => { res.statusCode = code; return res; };
  res.on("pipe", () => { streaming = true; });
  res.toWebResponse = () => {
    const body = Buffer.concat(chunks);
    const status = res.statusCode || 200;
    return new Response(status === 204 || status === 304 ? null : body, { status, headers: Object.fromEntries(headers) });
  };
  res.isStreaming = () => streaming;
  return res;
}
async function runHandler(handler, request, url) {
  const bodyText = ["GET", "HEAD"].includes(request.method) ? "" : await request.text();
  let body = {};
  if (bodyText) {
    try { body = JSON.parse(bodyText); }
    catch { return Response.json({ error: "JSON نامعتبر است." }, { status: 400 }); }
  }
  const headers = Object.fromEntries(request.headers.entries());
  if (!headers.host) headers.host = url.host;
  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    body,
    query: Object.fromEntries(url.searchParams.entries()),
    socket: { remoteAddress: "127.0.0.1" },
  };
  const res = responseCapture();
  try {
    await handler(req, res);
    if (!res.writableEnded && !res.isStreaming()) res.end();
    if (!res.writableFinished) {
      await Promise.race([
        finished(res),
        new Promise((_, reject) => setTimeout(() => reject(new Error("HTTP handler timed out")), 45000)),
      ]);
    }
    return res.toWebResponse();
  } catch {
    try { res.destroy(); } catch {}
    return Response.json({ error: "آزمایش‌گر HTTP در اجرای مسیر API با خطا روبه‌رو شد." }, { status: 500 });
  }
}
async function qaRoute(request, url) {
  if (url.pathname === "/__qa/health" && request.method === "GET") {
    const sql = database();
    const rows = await sql`SELECT current_database() AS database, current_setting('server_version') AS postgres_version, (SELECT count(*)::int FROM information_schema.tables WHERE table_schema='public') AS table_count`;
    return Response.json({ ok: true, ...rows[0] });
  }
  if (url.pathname === "/__qa/admin-cookie" && request.method === "GET") {
    const secret = process.env.AUTH_SECRET || "";
    const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    if (secret.length < 32 || !email) return Response.json({ error: "آماده‌سازی مدیر آزمایشی کامل نیست." }, { status: 503 });
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const jti = randomUUID();
    await database()`INSERT INTO auth_sessions (jti, user_id, role, email, expires_at) VALUES (${jti}, NULL, 'admin', ${email}, ${expiresAt.toISOString()})`;
    const token = await new SignJWT({ role: "admin", email, jti }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").setIssuer("afghan-store").setAudience("afghan-store-admin").sign(new TextEncoder().encode(secret));
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json", "Set-Cookie": `afghan_admin=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`, "Cache-Control": "no-store" } });
  }
  if (url.pathname === "/__qa/seed-app" && request.method === "POST") {
    try {
      const input = await request.json();
      const email = String(input.owner_email || "").trim().toLowerCase();
      if (!/^qa-http-\d+-extended@example\.invalid$/.test(email)) {
        return Response.json({ error: "شناسه مالک فقط برای کاربر ساختگی QA مجاز است." }, { status: 400 });
      }
      const sql = database();
      const users = await sql`SELECT id FROM users WHERE lower(email) = ${email} AND role = 'user' AND status = 'active' LIMIT 1`;
      if (!users.length) return Response.json({ error: "کاربر ساختگی QA پیدا نشد." }, { status: 404 });
      const existing = await sql`SELECT id, name, description, category, version, status FROM apps
        WHERE owner_id = ${users[0].id} AND name = 'QA HTTP Extended Seeded App'
        ORDER BY created_at DESC LIMIT 1`;
      if (existing.length) return Response.json({ ok: true, app: existing[0] });
      const rows = await sql`INSERT INTO apps
        (owner_id, name, description, category, version, status, reviewed_at)
        VALUES (${users[0].id}, 'QA HTTP Extended Seeded App',
          'Synthetic app fixture for isolated HTTP QA only.', 'ابزار', '1.0.0', 'published', now())
        RETURNING id, name, description, category, version, status`;
      return Response.json({ ok: true, app: rows[0] });
    } catch {
      return Response.json({ error: "ساخت برنامه ساختگی QA ناموفق بود." }, { status: 500 });
    }
  }
  if (url.pathname === "/__qa/cleanup" && request.method === "POST") {
    const input = await request.json();
    const email = String(input.owner_email || "").trim().toLowerCase();
    if (!/^qa-http-\d+-extended@example\.invalid$/.test(email)) {
      return Response.json({ error: "پاک‌سازی فقط برای کاربر ساختگی QA مجاز است." }, { status: 400 });
    }
    const sql = database();
    const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    // Remove sessions before users to satisfy the auth_sessions.user_id foreign key.
    await sql`DELETE FROM auth_sessions
      WHERE lower(email) LIKE 'qa-http-%-extended@example.invalid'
         OR lower(email) = ${adminEmail}`;
    // Clean every synthetic QA account, including leftovers from interrupted earlier runs.
    const users = await sql`SELECT id FROM users WHERE lower(email) LIKE 'qa-http-%-extended@example.invalid'`;
    const ids = users.map(x=>x.id);
    const appRows = ids.length ? await sql`SELECT id,apk_object_key FROM apps WHERE owner_id=ANY(${ids}::uuid[])` : [];
    const adminAppIds = Array.isArray(input.admin_app_ids)
      ? input.admin_app_ids.filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))).slice(0, 20)
      : [];
    const adminAppRows = await sql`SELECT id,apk_object_key FROM apps
      WHERE owner_id IS NULL AND (id=ANY(${adminAppIds}::uuid[]) OR name LIKE 'QA HTTP Extended Admin %')`;
    const allAppRows = [...appRows, ...adminAppRows];
    // Database cleanup must still complete when optional S3 credentials are absent.
    let client = null;
    try { client = s3(); } catch { client = null; }
    for (const app of allAppRows) {
      if (String(app.apk_object_key||'').startsWith('s3-apks/') && client) await client.send(new DeleteObjectCommand({Bucket:process.env.S3_BUCKET,Key:app.apk_object_key})).catch(()=>{});
    }
    const stagingKeys = Array.isArray(input.staging_object_keys)
      ? input.staging_object_keys.filter(key => /^s3-staging\/[0-9a-f-]{36}\.apk$/i.test(String(key))).slice(0, 20)
      : [];
    if (client) for (const key of stagingKeys) await client.send(new DeleteObjectCommand({Bucket:process.env.S3_BUCKET,Key:key})).catch(()=>{});
    if (allAppRows.length) {
      const appIds = allAppRows.map(x=>x.id);
      await sql`DELETE FROM reports WHERE app_id=ANY(${appIds}::uuid[])`;
      await sql`DELETE FROM app_reviews WHERE app_id=ANY(${appIds}::uuid[])`;
      await sql`DELETE FROM apps WHERE id=ANY(${appIds}::uuid[])`;
    }
    if (ids.length) {
      await sql`DELETE FROM app_reviews WHERE user_id=ANY(${ids}::uuid[])`;
      await sql`DELETE FROM business_profiles WHERE user_id=ANY(${ids}::uuid[])`;
      await sql`DELETE FROM credit_transactions WHERE user_id=ANY(${ids}::uuid[])`;
      await sql`DELETE FROM users WHERE id=ANY(${ids}::uuid[])`;
    }
    await sql`DELETE FROM reports WHERE lower(coalesce(reporter_email,'')) LIKE 'qa-http-%-extended@example.invalid'`;
    const announcementIds = Array.isArray(input.announcement_ids)
      ? input.announcement_ids.filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))).slice(0, 20)
      : [];
    await sql`DELETE FROM store_announcements
      WHERE lower(created_by) = ${adminEmail}
        AND title LIKE 'QA HTTP Extended %'`;
    await sql`DELETE FROM store_settings WHERE id=1 AND lower(updated_by)=${adminEmail}`;
    await sql`DELETE FROM audit_logs
      WHERE lower(actor_email) LIKE 'qa-http-%-extended@example.invalid'
         OR lower(actor_email) = ${adminEmail}`;
    await sql`DELETE FROM request_rate_limits`;
    const remaining = await sql`SELECT
      (SELECT count(*)::int FROM users WHERE lower(email) LIKE 'qa-http-%-extended@example.invalid') AS users,
      (SELECT count(*)::int FROM apps WHERE name LIKE 'QA HTTP Extended %') AS apps,
      (SELECT count(*)::int FROM apps WHERE id=ANY(${adminAppIds}::uuid[]) OR name LIKE 'QA HTTP Extended Admin %') AS admin_apps`;
    return Response.json({ ok: true, deleted_users: ids.length, deleted_apps: allAppRows.length, remaining: remaining[0] });
  }
  return Response.json({ error: "مسیر آزمایشی پیدا نشد." }, { status: 404 });
}
export default async function handler(request) {
  const expectedKey = process.env.QA_HTTP_KEY || "";
  const suppliedKey = request.headers.get("x-qa-key") || "";
  if (expectedKey.length < 32 || suppliedKey !== expectedKey) return new Response(null, { status: 404 });
  const url = new URL(request.url);
  if (url.pathname.startsWith("/__qa/")) {
    try { return await qaRoute(request, url); }
    catch { return Response.json({ error: "مسیر کمکی آزمایش با خطا روبه‌رو شد." }, { status: 500 }); }
  }
  const api = routes.get(url.pathname);
  if (!api) return Response.json({ error: "مسیر API پیدا نشد." }, { status: 404 });
  return runHandler(api, request, url);
}

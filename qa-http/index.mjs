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

const routes = new Map([
  ["/api/auth/register", register],
  ["/api/auth/login", login],
  ["/api/auth/session", session],
  ["/api/submissions", submissions],
  ["/api/apps", apps],
  ["/api/admin/users", adminUsers],
  ["/api/admin/submissions", adminSubmissions],
  ["/api/admin/reports", adminReports],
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
    const token = await new SignJWT({ role: "admin", email }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").setIssuer("afghan-store").setAudience("afghan-store-admin").sign(new TextEncoder().encode(secret));
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json", "Set-Cookie": `afghan_admin=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`, "Cache-Control": "no-store" } });
  }
  if (url.pathname === "/__qa/seed-app" && request.method === "POST") {
    const input = await request.json();
    const email = String(input.owner_email || "").trim().toLowerCase();
    const sql = database();
    const users = await sql`SELECT id FROM users WHERE lower(email)=${email} AND status='active' AND role='user' LIMIT 1`;
    if (!users.length) return Response.json({ error: "کاربر آزمایشی فعال پیدا نشد." }, { status: 404 });
    const id = randomUUID();
    const key = `s3-apks/${id}.apk`;
    const bytes = Buffer.from([0x50,0x4b,0x03,0x04, ...Array.from({length:78},(_,i)=>(i*37+11)%256)]);
    const client = s3();
    await client.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: bytes, ContentType: "application/vnd.android.package-archive", ContentLength: bytes.length }));
    try {
      const rows = await sql`INSERT INTO apps (id, owner_id, name, description, category, version, package_name, apk_object_key, file_size, status) VALUES (${id},${users[0].id},'QA HTTP Synthetic App','Synthetic test package for isolated API validation.','ابزار','1.0.0','com.qa.afghanmarket.synthetic',${key},${bytes.length},'published') RETURNING id,name,status,file_size`;
      return Response.json({ ok: true, app: rows[0], object_key: key, expected_bytes: bytes.length, expected_hex: bytes.toString("hex") });
    } catch (error) {
      await client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key })).catch(()=>{});
      throw error;
    }
  }
  if (url.pathname === "/__qa/result" && request.method === "POST") {
    const input = await request.json();
    const runId = String(input.run_id || "").slice(0, 100);
    const ok = input.ok === true;
    const output = Array.isArray(input.output) ? input.output.slice(0, 40).map(x => String(x).slice(0, 300)) : [];
    const error = String(input.error || "").slice(0, 300);
    if (!/^[a-zA-Z0-9-]{8,100}$/.test(runId)) return Response.json({ error: "شناسهٔ اجرای QA معتبر نیست." }, { status: 400 });
    const sql = database();
    const id = randomUUID();
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES ('qa-runner@afghan-market.invalid', 'qa_http_suite_result', 'qa', ${id}, ${JSON.stringify({ run_id: runId, ok, output, error })}::jsonb)`;
    return Response.json({ ok: true, recorded: true });
  }
  if (url.pathname === "/__qa/cleanup" && request.method === "POST") {
    const input = await request.json();
    const email = String(input.owner_email || "").trim().toLowerCase();
    if (!/^qa-http-[a-z0-9-]+@example\.invalid$/.test(email)) return Response.json({ error: "شناسهٔ پاک‌سازی آزمایشی معتبر نیست." }, { status: 400 });
    const sql = database();
    const users = await sql`SELECT id FROM users WHERE lower(email)=${email}`;
    const ids = users.map(x=>x.id);
    const appRows = ids.length ? await sql`SELECT id,apk_object_key FROM apps WHERE owner_id=ANY(${ids}::uuid[])` : [];
    const client = s3();
    for (const app of appRows) {
      if (String(app.apk_object_key||"").startsWith("s3-apks/")) await client.send(new DeleteObjectCommand({Bucket:process.env.S3_BUCKET,Key:app.apk_object_key})).catch(()=>{});
    }
    if (appRows.length) {
      const appIds = appRows.map(x=>x.id);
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
    await sql`DELETE FROM reports WHERE lower(coalesce(reporter_email,''))=${email}`;
    const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const announcementIds = Array.isArray(input.announcement_ids)
      ? input.announcement_ids.filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))).slice(0, 20)
      : [];
    if (announcementIds.length) {
      await sql`DELETE FROM store_announcements
        WHERE id = ANY(${announcementIds}::uuid[])
          AND lower(created_by) = ${adminEmail}
          AND title LIKE 'QA HTTP Extended %'`;
    }
    await sql`DELETE FROM audit_logs WHERE lower(actor_email) IN (${email}, ${adminEmail})`;
    await sql`DELETE FROM request_rate_limits`;
    const remaining = await sql`SELECT (SELECT count(*)::int FROM users WHERE lower(email)=${email}) AS users, (SELECT count(*)::int FROM apps WHERE owner_id=ANY(${ids}::uuid[])) AS apps`;
    return Response.json({ ok: true, deleted_users: ids.length, deleted_apps: appRows.length, remaining: remaining[0] });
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

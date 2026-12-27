import { createHash } from "node:crypto";
export function json(res, status, data) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify(data));
}

export function method(req, res, allowed) {
  if (!allowed.includes(req.method)) {
    res.setHeader("Allow", allowed.join(", "));
    json(res, 405, { error: "روش درخواست پشتیبانی نمی‌شود." });
    return false;
  }
  return true;
}

export function sameOrigin(req) {
  const origin = req.headers.origin;
  const host = String(req.headers.host || "").toLowerCase();
  if (!origin || !host) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") return false;
    return parsed.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

export function cookie(req, name) {
  const raw = req.headers.cookie || "";
  const part = raw.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  if (!part) return "";
  try { return decodeURIComponent(part.slice(name.length + 1)); }
  catch { return ""; }
}

// Persistent IP-based rate limiting. Only a one-way hash is stored.
export function clientIp(req) {
  const forwarded = req.headers?.["x-real-ip"] || String(req.headers?.["x-forwarded-for"] || "").split(",")[0] || req.socket?.remoteAddress || "unknown";
  return String(forwarded).trim().slice(0, 128) || "unknown";
}

export function rateLimitKey(req, scope, identity = "") {
  return createHash("sha256").update(String(scope) + "\\0" + clientIp(req) + "\\0" + String(identity)).digest("hex");
}

export async function enforceRateLimit(sql, req, scope, limit, windowSeconds, identity = "") {
  const keyHash = rateLimitKey(req, scope, identity);
  const rows = await sql`
    WITH cleanup AS (
      DELETE FROM api_rate_limits WHERE key_hash IN (
        SELECT key_hash FROM api_rate_limits WHERE expires_at < now() - interval '1 day' LIMIT 100
      )
      RETURNING key_hash
    )
    INSERT INTO api_rate_limits (key_hash, window_started_at, attempts, expires_at)
    VALUES (${keyHash}, now(), 1, now() + (${windowSeconds} * interval '1 second'))
    ON CONFLICT (key_hash) DO UPDATE SET
      window_started_at = CASE WHEN api_rate_limits.window_started_at <= now() - (${windowSeconds} * interval '1 second') THEN now() ELSE api_rate_limits.window_started_at END,
      attempts = CASE WHEN api_rate_limits.window_started_at <= now() - (${windowSeconds} * interval '1 second') THEN 1 ELSE api_rate_limits.attempts + 1 END,
      expires_at = now() + (${windowSeconds} * interval '1 second')
    RETURNING attempts, attempts <= ${limit} AS allowed,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (window_started_at + (${windowSeconds} * interval '1 second') - now()))))::int AS retry_after
  `;
  const row = rows[0];
  return { allowed: row?.allowed === true, retryAfter: Math.max(1, Number(row?.retry_after) || windowSeconds) };
}

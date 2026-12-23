import { createHash } from "node:crypto";

let lastCleanupAt = 0;

export function clientIp(req) {
  // Vercel overwrites both headers with the public client IP. Prefer its
  // x-real-ip value; when running behind another trusted proxy, the first
  // X-Forwarded-For entry is the originating client (not the last proxy).
  const realIp = String(req.headers?.["x-real-ip"] || "").split(",")[0].trim();
  const forwarded = req.headers?.["x-forwarded-for"];
  const chain = Array.isArray(forwarded) ? forwarded.join(",") : String(forwarded || "");
  const forwardedIp = chain.split(",").map(value => value.trim()).filter(Boolean)[0];
  const ip = realIp || forwardedIp || String(req.socket?.remoteAddress || "unknown");
  return ip.slice(0, 128);
}

function bucketKey(scope, subject) {
  return createHash("sha256").update(scope + "\0" + String(subject || "unknown")).digest("hex");
}

export async function consumeRateLimit(sql, scope, subject, maximum, windowSeconds) {
  if (!Number.isInteger(maximum) || maximum < 1 || !Number.isInteger(windowSeconds) || windowSeconds < 1) throw new TypeError("Invalid rate limit configuration");
  const now = Date.now();
  if (now - lastCleanupAt > 60 * 60 * 1000) {
    await sql`DELETE FROM request_rate_limits WHERE updated_at < now() - interval '24 hours'`;
    lastCleanupAt = now;
  }
  const key = bucketKey(scope, subject);
  const rows = await sql`
    INSERT INTO request_rate_limits (bucket_key, window_started_at, request_count, updated_at)
    VALUES (${key}, now(), 1, now())
    ON CONFLICT (bucket_key) DO UPDATE SET
      window_started_at = CASE WHEN request_rate_limits.window_started_at <= now() - make_interval(secs => ${windowSeconds}) THEN now() ELSE request_rate_limits.window_started_at END,
      request_count = CASE WHEN request_rate_limits.window_started_at <= now() - make_interval(secs => ${windowSeconds}) THEN 1 ELSE request_rate_limits.request_count + 1 END,
      updated_at = now()
    RETURNING request_count,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (window_started_at + make_interval(secs => ${windowSeconds}) - now()))))::integer AS retry_after_seconds
  `;
  const count = Number(rows[0]?.request_count || 0);
  return { allowed: count <= maximum, retryAfterSeconds: Number(rows[0]?.retry_after_seconds || windowSeconds) };
}
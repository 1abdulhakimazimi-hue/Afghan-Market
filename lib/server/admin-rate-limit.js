import { clientIp, consumeRateLimit } from "./rate-limit.js";

/**
 * Apply independent per-IP and per-admin-account limits to an authenticated
 * administrative API route. Call only after requireAdmin has succeeded.
 */
export async function enforceAdminRateLimit(sql, req, admin, scope, maximum = 60, windowSeconds = 60) {
  const [ipLimit, accountLimit] = await Promise.all([
    consumeRateLimit(sql, `admin-${scope}-ip`, clientIp(req), maximum, windowSeconds),
    consumeRateLimit(sql, `admin-${scope}-account`, admin.email, maximum, windowSeconds)
  ]);
  return {
    allowed: ipLimit.allowed && accountLimit.allowed,
    retryAfterSeconds: Math.max(ipLimit.retryAfterSeconds, accountLimit.retryAfterSeconds)
  };
}

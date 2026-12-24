import { randomUUID } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function createAuthSession(sql, { userId = null, role, email, expiresAt }) {
  if (!["user", "admin"].includes(role) || !email || !(expiresAt instanceof Date) || !Number.isFinite(expiresAt.getTime())) {
    throw new TypeError("Invalid auth session details");
  }
  if (role === "user" && !UUID.test(String(userId || ""))) throw new TypeError("User session requires a valid user ID");
  if (role === "admin" && userId !== null) throw new TypeError("Admin session must not have a user ID");
  const jti = randomUUID();
  await sql`INSERT INTO auth_sessions (jti, user_id, role, email, expires_at)
    VALUES (${jti}, ${userId}, ${role}, ${email.toLowerCase()}, ${expiresAt.toISOString()})`;
  return jti;
}

export async function hasActiveAuthSession(sql, payload, role) {
  const jti = String(payload?.jti || "");
  const email = String(payload?.email || "").trim().toLowerCase();
  if (!UUID.test(jti) || !email || payload?.role !== role) return false;
  let rows;
  if (role === "user") {
    const userId = String(payload?.sub || "");
    if (!UUID.test(userId)) return false;
    rows = await sql`SELECT jti FROM auth_sessions
      WHERE jti = ${jti} AND user_id = ${userId} AND role = 'user'
        AND lower(email) = ${email} AND expires_at > now() AND revoked_at IS NULL
      LIMIT 1`;
  } else if (role === "admin") {
    rows = await sql`SELECT jti FROM auth_sessions
      WHERE jti = ${jti} AND user_id IS NULL AND role = 'admin'
        AND lower(email) = ${email} AND expires_at > now() AND revoked_at IS NULL
      LIMIT 1`;
  } else {
    return false;
  }
  return rows.length > 0;
}

export async function revokeAuthSession(sql, payload) {
  const jti = String(payload?.jti || "");
  if (!UUID.test(jti)) return false;
  const rows = await sql`UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, now())
    WHERE jti = ${jti} AND revoked_at IS NULL RETURNING jti`;
  return rows.length > 0;
}

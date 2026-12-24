import { jwtVerify } from "jose";
import { neon } from "@neondatabase/serverless";
import { cookie } from "./http.js";
import { hasActiveAuthSession } from "./sessions.js";

export async function requireAdmin(req) {
  const secret = process.env.AUTH_SECRET || "";
  const token = cookie(req, "afghan_admin");
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (secret.length < 32 || !token || !databaseUrl) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      issuer: "afghan-store", audience: "afghan-store-admin"
    });
    const expected = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    if (payload.role !== "admin" || payload.email !== expected) return null;
    const sql = neon(databaseUrl);
    if (!await hasActiveAuthSession(sql, payload, "admin")) return null;
    return { email: payload.email };
  } catch { return null; }
}

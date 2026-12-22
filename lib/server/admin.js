import { jwtVerify } from "jose";
import { cookie } from "./http.js";

export async function requireAdmin(req) {
  const secret = process.env.AUTH_SECRET || "";
  const token = cookie(req, "afghan_admin");
  if (secret.length < 32 || !token) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      issuer: "afghan-store", audience: "afghan-store-admin"
    });
    const expected = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    if (payload.role !== "admin" || payload.email !== expected) return null;
    return { email: payload.email };
  } catch { return null; }
}

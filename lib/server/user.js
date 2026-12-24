import { jwtVerify } from "jose";
import { cookie } from "./http.js";

export async function requireUser(req) {
  const token = cookie(req, "afghan_user");
  const secret = process.env.AUTH_SECRET || "";
  if (!token || secret.length < 32) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      issuer: "afghan-store", audience: "afghan-store-user"
    });
    if (!payload.sub || !payload.email) return null;
    return { id: String(payload.sub), email: String(payload.email).toLowerCase() };
  } catch { return null; }
}

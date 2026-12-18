import { jwtVerify } from "jose";
import { cookie } from "./http.js";

export async function requireCustomer(req) {
  const secret = process.env.AUTH_SECRET || "";
  const token = cookie(req, "afghan_customer");
  if (secret.length < 32 || !token) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      issuer: "afghan-market",
      audience: "afghan-market-customer"
    });
    if (payload.role !== "user" || !payload.sub) return null;
    return { id: payload.sub, email: payload.email, name: payload.name };
  } catch {
    return null;
  }
}

export function setCustomerCookie(res, token) {
  res.setHeader("Set-Cookie", `afghan_customer=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=604800`);
}

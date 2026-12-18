import { json, method, sameOrigin } from "../_lib/http.js";

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  res.setHeader("Set-Cookie", "afghan_customer=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
  return json(res, 200, { ok: true });
}

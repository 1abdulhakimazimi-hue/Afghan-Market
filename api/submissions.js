import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { json, method, sameOrigin, cookie } from "./_lib/http.js";

function validReleaseUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "github.com" &&
      /^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/releases\/download\/[A-Za-z0-9_.-]+\/[^/]+\.apk$/i.test(u.pathname);
  } catch { return false; }
}

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const token = cookie(req, "afghan_user");
  const secret = process.env.AUTH_SECRET || "";
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!token || secret.length < 32) return json(res, 401, { error: "برای ارسال برنامه، ابتدا وارد حساب کاربری شوید." });
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده در دسترس نیست." });
  let userId;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { issuer: "afghan-store", audience: "afghan-store-user" });
    userId = payload.sub;
    if (!userId) throw new Error("invalid user");
  } catch {
    return json(res, 401, { error: "نشست شما معتبر نیست؛ دوباره وارد حساب شوید." });
  }

  const name = String(req.body?.name || "").trim().slice(0, 120);
  const description = String(req.body?.description || "").trim().slice(0, 2000);
  const category = String(req.body?.category || "").trim().slice(0, 40);
  const version = String(req.body?.version || "").trim().slice(0, 40);
  const downloadUrl = String(req.body?.download_url || "").trim();
  const iconUrl = String(req.body?.icon_url || "").trim().slice(0, 1000);
  let validIcon = !iconUrl;
  try { const icon = new URL(iconUrl); validIcon = icon.protocol === "https:"; } catch { if (iconUrl) validIcon = false; }
  const allowed = ["شبکه اجتماعی","ابزار","بازی","آموزشی","سرگرمی","عکاسی","هوش مصنوعی","موسیقی","امنیت","کسب‌وکار","برنامه‌های افغانی","سایر"];
  if (name.length < 2 || !allowed.includes(category) || !version || !validReleaseUrl(downloadUrl) || !validIcon) {
    return json(res, 400, { error: "نام، دسته‌بندی، نسخه و لینک مستقیم APK معتبر از GitHub Releases الزامی است." });
  }
  if (description.length < 10) return json(res, 400, { error: "لطفاً توضیح کوتاهی درباره برنامه بنویسید." });

  try {
    const sql = neon(databaseUrl);
    const business = await sql`SELECT id FROM business_profiles WHERE user_id = ${userId} AND status = 'active' LIMIT 1`;
    if (!business.length) return json(res, 403, { error: "برای انتشار برنامه، ابتدا حساب تجاری خود را بسازید." });
    const rows = await sql`INSERT INTO apps (name, description, category, version, icon_url, apk_object_key, owner_id, status)
      VALUES (${name}, ${description}, ${category}, ${version}, ${iconUrl || null}, ${downloadUrl}, ${userId}, 'pending')
      RETURNING id, name, category, version, status, created_at`;
    return json(res, 201, { ok: true, submission: rows[0], message: "برنامه شما با موفقیت برای بررسی مدیر ارسال شد." });
  } catch {
    return json(res, 500, { error: "ارسال برنامه انجام نشد؛ لطفاً بعداً دوباره تلاش کنید." });
  }
}

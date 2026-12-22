import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { json, method, sameOrigin, cookie } from "./_lib/http.js";

function validReleaseUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "github.com" && u.pathname.split("/").length === 7 && u.pathname.includes("/releases/download/") && u.pathname.toLowerCase().endsWith(".apk") && !u.pathname.includes("..");
  } catch { return false; }
}

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST"])) return;
  if (req.method === "POST" && !sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const token = cookie(req, "afghan_user");
  const secret = process.env.AUTH_SECRET || "";
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!token || secret.length < 32) return json(res, 401, { error: "ابتدا وارد حساب کاربری شوید." });
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده در دسترس نیست." });
  let userId;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { issuer: "afghan-store", audience: "afghan-store-user" });
    userId = payload.sub;
    if (!userId) throw new Error("invalid user");
  } catch {
    return json(res, 401, { error: "نشست شما معتبر نیست؛ دوباره وارد حساب شوید." });
  }

  const sql = neon(databaseUrl);
  if (String(req.query?.my_apps || "") === "1") {\n    if (req.method !== "GET") return json(res, 405, { error: "روش درخواست پشتیبانی نمی‌شود." });\n    try {\n      const rows = await sql`SELECT a.id,a.name,a.category,a.version,a.status,a.downloads,a.created_at,a.reviewed_at,COALESCE(bp.business_name,'') AS business_name,COALESCE(bp.developer_name,'') AS developer_name FROM apps a LEFT JOIN business_profiles bp ON bp.user_id=a.owner_id WHERE a.owner_id=${userId} ORDER BY a.created_at DESC LIMIT 200`;\n      return json(res, 200, { apps: rows });\n    } catch { return json(res, 500, { error: "خواندن برنامه‌های شما ناموفق بود." }); }\n  }\n  if (String(req.query?.business_profile || "") === "1") {
    try {
      if (req.method === "GET") {
        const rows = await sql`SELECT business_name,developer_name,contact_email,website_url,description,status,created_at FROM business_profiles WHERE user_id=${userId} LIMIT 1`;
        return json(res, 200, { business: rows[0] || null });
      }
      const businessName = String(req.body?.business_name || "").trim().slice(0, 120);
      const developerName = String(req.body?.developer_name || "").trim().slice(0, 120);
      const contactEmail = String(req.body?.contact_email || "").trim().toLowerCase().slice(0, 254);
      const website = String(req.body?.website_url || "").trim().slice(0, 500);
      const description = String(req.body?.description || "").trim().slice(0, 1000);
      if (businessName.length < 2 || developerName.length < 2) return json(res, 400, { error: "نام حساب تجاری و نام سازنده باید حداقل ۲ حرف باشد." });
      if (!contactEmail.includes("@") || contactEmail.lastIndexOf(".") <= contactEmail.indexOf("@") + 1) return json(res, 400, { error: "ایمیل تماس معتبر وارد کنید." });
      let validWebsite = null;
      if (website) { try { const u = new URL(website); if (u.protocol !== "https:") throw new Error(); validWebsite = u.toString(); } catch { return json(res, 400, { error: "نشانی وب‌سایت باید با https آغاز شود." }); } }
      const rows = await sql`INSERT INTO business_profiles(user_id,business_name,developer_name,contact_email,website_url,description)
        VALUES(${userId},${businessName},${developerName},${contactEmail},${validWebsite},${description})
        ON CONFLICT(user_id) DO UPDATE SET business_name=EXCLUDED.business_name,developer_name=EXCLUDED.developer_name,contact_email=EXCLUDED.contact_email,website_url=EXCLUDED.website_url,description=EXCLUDED.description,updated_at=now()
        RETURNING business_name,developer_name,contact_email,website_url,description,status,created_at`;
      return json(res, 200, { ok: true, business: rows[0], message: "حساب تجاری شما ساخته شد. اکنون می‌توانید برنامه ارسال کنید." });
    } catch {
      return json(res, 500, { error: "ساخت یا دریافت حساب تجاری انجام نشد." });
    }
  }
  if (req.method !== "POST") return json(res, 400, { error: "درخواست معتبر نیست." });

  const name = String(req.body?.name || "").trim().slice(0, 120);
  const description = String(req.body?.description || "").trim().slice(0, 2000);
  const category = String(req.body?.category || "").trim().slice(0, 40);
  const version = String(req.body?.version || "").trim().slice(0, 40);
  const downloadUrl = String(req.body?.download_url || "").trim();
  const iconUrl = String(req.body?.icon_url || "").trim().slice(0, 1000);
  const screenshots = Array.from({length: 6}, (_, i) => String(req.body?.["screenshot_" + (i + 1)] || "").trim());
  const validScreenshots = screenshots.every(value => {
    try { const u = new URL(value); return u.protocol === "https:" && u.hostname.length > 0; } catch { return false; }
  });
  let validIcon = !iconUrl;
  try { const icon = new URL(iconUrl); validIcon = icon.protocol === "https:"; } catch { if (iconUrl) validIcon = false; }
  const allowed = ["شبکه اجتماعی","ابزار","بازی","آموزشی","سرگرمی","عکاسی","هوش مصنوعی","موسیقی","امنیت","کسب‌وکار","برنامه‌های افغانی","سایر"];
  if (name.length < 2 || !allowed.includes(category) || !version || !validReleaseUrl(downloadUrl) || !validIcon || !validScreenshots)
    return json(res, 400, { error: "نام، دسته‌بندی، نسخه، لینک APK و هر شش لینک تصویر معتبر با HTTPS الزامی است." });
  if (description.length < 10) return json(res, 400, { error: "لطفاً توضیح کوتاهی درباره برنامه بنویسید." });

  try {
    const business = await sql`SELECT id FROM business_profiles WHERE user_id = ${userId} AND status = 'active' LIMIT 1`;
    if (!business.length) return json(res, 403, { error: "برای انتشار برنامه، ابتدا حساب تجاری خود را بسازید." });
    const rows = await sql`INSERT INTO apps (name, description, category, version, icon_url, apk_object_key, owner_id, status, screenshots)
      VALUES (${name}, ${description}, ${category}, ${version}, ${iconUrl || null}, ${downloadUrl}, ${userId}, 'pending', ${JSON.stringify(screenshots)}::jsonb)
      RETURNING id, name, category, version, status, created_at`;
    return json(res, 201, { ok: true, submission: rows[0], message: "برنامه شما با موفقیت برای بررسی مدیر ارسال شد." });
  } catch {
    return json(res, 500, { error: "ارسال برنامه انجام نشد؛ لطفاً دوباره تلاش کنید." });
  }
}


-- پروفایل حساب‌های تجاری توسعه‌دهندگان
CREATE TABLE IF NOT EXISTS business_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  business_name VARCHAR(120) NOT NULL,
  developer_name VARCHAR(120) NOT NULL,
  contact_email VARCHAR(254) NOT NULL,
  website_url TEXT,
  description TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'pending', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS business_profiles_status_idx
  ON business_profiles(status);

-- امتیازها و نظرهای کاربران برای برنامه‌ها
CREATE TABLE IF NOT EXISTS app_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review_text VARCHAR(1200) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (app_id, user_id)
);

CREATE INDEX IF NOT EXISTS app_reviews_app_created_idx
  ON app_reviews(app_id, created_at DESC);

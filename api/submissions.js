import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { json, method, sameOrigin, cookie } from "../lib/server/http.js";
import { consumeRateLimit } from "../lib/server/rate-limit.js";
import { validReleaseUrl } from "../lib/server/release-download.js";
import { hasActiveAuthSession } from "../lib/server/sessions.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST"])) return;
  if (req.method === "POST" && !sameOrigin(req)) {
    return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  }

  const token = cookie(req, "afghan_user");
  const secret = process.env.AUTH_SECRET || "";
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!token || secret.length < 32) {
    return json(res, 401, { error: "ابتدا وارد حساب کاربری شوید." });
  }
  if (!databaseUrl) {
    return json(res, 503, { error: "پایگاه‌داده در دسترس نیست." });
  }

  let userId;
  let userPayload;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      issuer: "afghan-store",
      audience: "afghan-store-user"
    });
    userPayload = payload;
    userId = payload.sub;
    if (!userId || payload.role !== "user") throw new Error("نشست کاربر معتبر نیست.");
  } catch {
    return json(res, 401, { error: "نشست شما معتبر نیست؛ دوباره وارد حساب شوید." });
  }

  const sql = neon(databaseUrl);
  try {
    if (!await hasActiveAuthSession(sql, userPayload, "user")) return json(res, 401, { error: "نشست شما پایان یافته است؛ دوباره وارد شوید." });
    const activeUser = await sql`SELECT id FROM users WHERE id = ${userId} AND status = 'active' LIMIT 1`;
    if (!activeUser.length) {
      return json(res, 403, { error: "این حساب کاربری فعال نیست." });
    }
    if (req.method === "POST") {
      let limit;
      try { limit = await consumeRateLimit(sql, "user-submission", userId, 8, 3600); }
      catch { return json(res, 503, { error: "سامانهٔ امنیتی ارسال درخواست موقتاً در دسترس نیست." }); }
      if (!limit.allowed) return json(res, 429, { error: "تعداد درخواست‌های شما در این بازه بیش از حد مجاز است.", retry_after: limit.retryAfterSeconds });
    }

    if (String(req.query?.my_apps || "") === "1") {
      if (req.method !== "GET") {
        return json(res, 405, { error: "روش درخواست پشتیبانی نمی‌شود." });
      }
      const rows = await sql`SELECT
          a.id, a.name, a.category, a.version, a.status, a.downloads,
          a.created_at, a.reviewed_at,
          COALESCE(bp.business_name, '') AS business_name,
          COALESCE(bp.developer_name, '') AS developer_name
        FROM apps a
        LEFT JOIN business_profiles bp ON bp.user_id = a.owner_id
        WHERE a.owner_id = ${userId}
        ORDER BY a.created_at DESC
        LIMIT 200`;
      return json(res, 200, { apps: rows });
    }

    if (String(req.query?.business_profile || "") === "1") {
      if (req.method === "GET") {
        const rows = await sql`SELECT business_name, developer_name, contact_email,
            website_url, description, status, created_at
          FROM business_profiles WHERE user_id = ${userId} LIMIT 1`;
        return json(res, 200, { business: rows[0] || null });
      }

      const businessName = String(req.body?.business_name || "").trim().slice(0, 120);
      const developerName = String(req.body?.developer_name || "").trim().slice(0, 120);
      const contactEmail = String(req.body?.contact_email || "").trim().toLowerCase().slice(0, 254);
      const website = String(req.body?.website_url || "").trim().slice(0, 500);
      const description = String(req.body?.description || "").trim().slice(0, 1000);

      if (businessName.length < 2 || developerName.length < 2) {
        return json(res, 400, { error: "نام حساب تجاری و نام سازنده باید حداقل ۲ حرف باشد." });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
        return json(res, 400, { error: "ایمیل تماس معتبر وارد کنید." });
      }

      let validWebsite = null;
      if (website) {
        if (!validHttpsUrl(website)) {
          return json(res, 400, { error: "نشانی وب‌سایت باید با https آغاز شود." });
        }
        validWebsite = new URL(website).toString();
      }

      const rows = await sql`INSERT INTO business_profiles
          (user_id, business_name, developer_name, contact_email, website_url, description)
        VALUES (${userId}, ${businessName}, ${developerName}, ${contactEmail}, ${validWebsite}, ${description})
        ON CONFLICT (user_id) DO UPDATE SET
          business_name = EXCLUDED.business_name,
          developer_name = EXCLUDED.developer_name,
          contact_email = EXCLUDED.contact_email,
          website_url = EXCLUDED.website_url,
          description = EXCLUDED.description,
          updated_at = now()
        RETURNING business_name, developer_name, contact_email, website_url,
          description, status, created_at`;
      return json(res, 200, {
        ok: true,
        business: rows[0],
        message: "حساب تجاری شما ذخیره شد."
      });
    }

    if (req.method !== "POST") {
      return json(res, 400, { error: "درخواست معتبر نیست." });
    }

    const name = String(req.body?.name || "").trim().slice(0, 120);
    const description = String(req.body?.description || "").trim().slice(0, 2000);
    const category = String(req.body?.category || "").trim().slice(0, 40);
    const version = String(req.body?.version || "").trim().slice(0, 40);
    const downloadUrl = String(req.body?.download_url || "").trim();
    const iconUrl = String(req.body?.icon_url || "").trim().slice(0, 1000);
    const screenshots = Array.from({ length: 6 }, (_, index) =>
      String(req.body?.[`screenshot_${index + 1}`] || "").trim()
    );

    const allowedCategories = [
      "شبکه اجتماعی", "ابزار", "بازی", "آموزشی", "سرگرمی", "فیلم و سریال", "تم‌ها", "عکاسی",
      "هوش مصنوعی", "موسیقی", "امنیت", "کسب‌وکار", "برنامه‌های افغانی", "سایر"
    ];

    if (name.length < 2 || !allowedCategories.includes(category) ||
        !version || version.length > 40 || !validReleaseUrl(downloadUrl)) {
      return json(res, 400, {
        error: "نام، دسته‌بندی، نسخه و لینک مستقیم APK معتبر الزامی است."
      });
    }
    if (description.length < 10) {
      return json(res, 400, { error: "لطفاً توضیح کوتاهی درباره برنامه بنویسید." });
    }
    if (iconUrl && !validHttpsUrl(iconUrl)) {
      return json(res, 400, { error: "لینک آیکون باید معتبر و با HTTPS باشد." });
    }
    const suppliedScreenshots = screenshots.filter(Boolean);
    if (suppliedScreenshots.some(url => !validHttpsUrl(url))) {
      return json(res, 400, {
        error: "هر تصویر واردشده باید لینک معتبر HTTPS داشته باشد."
      });
    }

    const business = await sql`SELECT id FROM business_profiles
      WHERE user_id = ${userId} AND status = 'active' LIMIT 1`;
    if (!business.length) {
      return json(res, 403, {
        error: "برای ارسال برنامه، ابتدا حساب تجاری فعال بسازید."
      });
    }

    const rows = await sql`INSERT INTO apps
        (name, description, category, version, icon_url, apk_object_key,
         owner_id, status, screenshots)
      VALUES
        (${name}, ${description}, ${category}, ${version},
         ${iconUrl || null}, ${downloadUrl}, ${userId}, 'pending',
         ${JSON.stringify(suppliedScreenshots)}::jsonb)
      RETURNING id, name, category, version, status, created_at`;

    return json(res, 201, {
      ok: true,
      submission: rows[0],
      message: "برنامه شما با موفقیت برای بررسی مدیر ارسال شد."
    });
  } catch (error) {
    return json(res, 500, {
      error: "درخواست انجام نشد؛ ساختار پایگاه‌داده و اتصال سرور را بررسی کنید."
    });
  }
}

import { handleUpload } from "@vercel/blob/client";
import { requireAdmin } from "../../lib/server/admin.js";
import { json, method, sameOrigin } from "../../lib/server/http.js";

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "ابتدا وارد حساب مدیر شوید." });
  try {
    const result = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^apks\/[a-zA-Z0-9._-]{1,120}\.apk$/i.test(pathname) || pathname.includes("..")) {
          throw new Error("نام فایل APK معتبر نیست.");
        }
        return {
          access: "private",
          addRandomSuffix: true,
          allowedContentTypes: ["application/vnd.android.package-archive", "application/octet-stream"],
          maximumSizeInBytes: 300 * 1024 * 1024,
          tokenPayload: JSON.stringify({ admin: admin.email })
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        if (!blob.pathname.startsWith("apks/") || !blob.pathname.toLowerCase().endsWith(".apk")) {
          throw new Error("مسیر فایل بارگذاری‌شده معتبر نیست.");
        }
      }
    });
    return json(res, 200, result);
  } catch (error) {
    return json(res, 400, { error: error?.message || "بارگذاری فایل APK ناموفق بود." });
  }
}

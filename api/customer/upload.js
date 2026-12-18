import { handleUpload } from "@vercel/blob/client";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireCustomer } from "../_lib/customer.js";

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const user = await requireCustomer(req);
  if (!user) return json(res, 401, { error: "برای بارگذاری فایل وارد حساب کاربری شوید." });
  if (!process.env.BLOB_READ_WRITE_TOKEN) return json(res, 503, { error: "فضای ذخیره فایل هنوز به افغان مارکت وصل نشده است." });
  try {
    const body = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!String(pathname).toLowerCase().endsWith(".apk")) throw new Error("فقط فایل APK مجاز است.");
        return {
          allowedContentTypes: ["application/vnd.android.package-archive", "application/octet-stream"],
          maximumSizeInBytes: 150 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ userId: user.id })
        };
      },
      onUploadCompleted: async () => {}
    });
    return res.status(200).json(body);
  } catch {
    return json(res, 400, { error: "بارگذاری فایل انجام نشد. فایل APK معتبر انتخاب کنید." });
  }
}

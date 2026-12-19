import { neon } from "@neondatabase/serverless";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { json, method } from "./_lib/http.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET"])) return;
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "فروشگاه هنوز به دیتابیس وصل نشده است.", apps: [] });
  try {
    const sql = neon(databaseUrl);
    const downloadId = String(req.query?.download_id || "").trim();
    if (downloadId) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(downloadId)) {
        return json(res, 400, { error: "شناسه برنامه معتبر نیست." });
      }
      const found = await sql`SELECT id, apk_object_key FROM apps WHERE id = ${downloadId} AND status = 'published' LIMIT 1`;
      if (!found.length || !found[0].apk_object_key) return json(res, 404, { error: "فایل دانلود پیدا نشد." });
      const stored = found[0].apk_object_key;
      let destination = stored;
      if (!/^https:\\/\\//i.test(stored)) {
        const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
        if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
          return json(res, 503, { error: "ذخیره‌سازی فایل هنوز وصل نشده است." });
        }
        const client = new S3Client({ region: "auto", endpoint: S3_ENDPOINT, credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY } });
        destination = await getSignedUrl(client, new GetObjectCommand({ Bucket: S3_BUCKET, Key: stored }), { expiresIn: 900 });
      }
      await sql`UPDATE apps SET downloads = downloads + 1 WHERE id = ${downloadId}`;
      res.statusCode = 302;
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Location", destination);
      return res.end();
    }
    const category = String(req.query?.category || "").trim();
    const search = String(req.query?.q || "").trim().slice(0, 100);
    const rows = await sql`
      SELECT id, name, description, category, version, icon_url, apk_object_key AS stored_key, downloads, created_at
      FROM apps
      WHERE status = 'published'
        AND (${category} = '' OR category = ${category})
        AND (${search} = '' OR name ILIKE ${'%' + search + '%'} OR description ILIKE ${'%' + search + '%'})
      ORDER BY created_at DESC
      LIMIT 100
    `;
    const hasStorage = process.env.S3_ENDPOINT && process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY;
    const client = hasStorage ? new S3Client({ region: "auto", endpoint: process.env.S3_ENDPOINT, credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY } }) : null;
    const apps = await Promise.all(rows.map(async (row) => {
      let download_url = row.stored_key;
      if (client && row.stored_key && !/^https:\/\//i.test(row.stored_key)) {
        download_url = await getSignedUrl(client, new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: row.stored_key }), { expiresIn: 900 });
      }
      const { stored_key, ...app } = row;
      return { ...app, download_url: `/api/apps?download_id=${encodeURIComponent(row.id)}` };
    }));
    return json(res, 200, { apps });
  } catch {
    return json(res, 500, { error: "خواندن فهرست برنامه‌ها ممکن نشد.", apps: [] });
  }
}

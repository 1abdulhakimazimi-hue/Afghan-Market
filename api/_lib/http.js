export function json(res, status, data) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify(data));
}

export function method(req, res, allowed) {
  if (!allowed.includes(req.method)) {
    res.setHeader("Allow", allowed.join(", "));
    json(res, 405, { error: "روش درخواست پشتیبانی نمی‌شود." });
    return false;
  }
  return true;
}

export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  const allowedOrigins = new Set(["https://afghan-market-6js6.vercel.app"]);
  for (const host of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]) {
    if (host) allowedOrigins.add("https://" + host.replace(/^https?:\\/\\//, ""));
  }
  const configuredOrigin = process.env.APP_ORIGIN || "";
  try {
    if (configuredOrigin) allowedOrigins.add(new URL(configuredOrigin).origin);
    return allowedOrigins.has(new URL(origin).origin);
  } catch {
    return false;
  }
}

export function cookie(req, name) {
  const raw = req.headers.cookie || "";
  const part = raw.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : "";
}

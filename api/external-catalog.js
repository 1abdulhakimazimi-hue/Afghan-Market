const SOURCES = {
  fdroid: "https://search.f-droid.org/api/search_apps",
  github: "https://api.github.com/search/repositories",
  gitlab: "https://gitlab.com/api/v4/projects"
};
const safeText = (value, max = 500) => String(value ?? "").replace(/[\\u0000-\\u001f\\u007f]/g, " ").trim().slice(0, max);
function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=120, stale-while-revalidate=300");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
async function getJson(url, headers = {}) {
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Afghan-Market-External-Catalog/1.0", ...headers }, signal: AbortSignal.timeout(12000), redirect: "error" });
  if (!response.ok) throw new Error("upstream_" + response.status);
  return response.json();
}
function fdroidRows(data) {
  const rows = Array.isArray(data) ? data : data?.apps || data?.results || data?.packages || data?.hits?.hits || [];
  return rows.slice(0, 20).map((raw) => {
    const a = raw?._source || raw || {};
    const id = safeText(a.packageName || a.package_name || a.id, 180);
    if (!id) return null;
    return {
      source: "fdroid", sourceLabel: "F-Droid", id,
      name: safeText(a.name || a.packageName || id, 160),
      summary: safeText(a.summary || a.description || a.short_description, 360),
      icon: typeof a.icon === "string" && a.icon.startsWith("https://") ? a.icon : null,
      version: safeText(a.suggestedVersionName || a.versionName || a.version, 80),
      sourceUrl: "https://f-droid.org/packages/" + encodeURIComponent(id) + "/",
      releaseUrl: "https://f-droid.org/packages/" + encodeURIComponent(id) + "/",
      verified: false, downloadable: false,
      verification: "نمایش اطلاعات؛ امضای نمایه و APK هنوز در این سرویس بررسی نشده است."
    };
  }).filter(Boolean);
}
async function githubRows(query) {
  const search = await getJson("https://api.github.com/search/repositories?q=" + encodeURIComponent(query + " android") + "&sort=updated&per_page=5");
  const repos = (search.items || []).slice(0, 5);
  const rows = await Promise.all(repos.map(async repo => {
    const releases = await getJson("https://api.github.com/repos/" + encodeURIComponent(repo.full_name).replace("%2F","/") + "/releases?per_page=1").catch(() => []);
    const release = releases[0];
    const page = release?.html_url || repo.html_url;
    return {
      source: "github", sourceLabel: "GitHub Releases", id: safeText(repo.full_name, 180),
      name: safeText(repo.name, 160), summary: safeText(repo.description, 360),
      icon: repo.owner?.avatar_url || null, version: safeText(release?.tag_name, 80),
      sourceUrl: repo.html_url, releaseUrl: page,
      verified: false, downloadable: false,
      verification: "صفحهٔ انتشار اصلی؛ امضای فایل و هویت ناشر هنوز بررسی نشده است."
    };
  }));
  return rows;
}
async function gitlabRows(query) {
  const projects = await getJson("https://gitlab.com/api/v4/projects?search=" + encodeURIComponent(query) + "&order_by=last_activity_at&sort=desc&per_page=5");
  return Promise.all((projects || []).slice(0,5).map(async project => {
    const releases = await getJson("https://gitlab.com/api/v4/projects/" + encodeURIComponent(project.id) + "/releases?per_page=1").catch(() => []);
    const release = releases[0];
    const base = project.web_url;
    return {
      source: "gitlab", sourceLabel: "GitLab Releases", id: safeText(project.path_with_namespace,180),
      name: safeText(project.name,160), summary: safeText(project.description,360),
      icon: project.avatar_url || null, version: safeText(release?.tag_name,80),
      sourceUrl: base, releaseUrl: release?._links?.self ? base + "/-/releases/" + encodeURIComponent(release.tag_name) : base + "/-/releases",
      verified: false, downloadable: false,
      verification: "صفحهٔ انتشار اصلی؛ امضای فایل و هویت ناشر هنوز بررسی نشده است."
    };
  }));
}
export default async function handler(req, res) {
  if (req.method !== "GET") return json(res,405,{error:"روش درخواست مجاز نیست."});
  const provider = safeText(req.query?.source || "fdroid",20).toLowerCase();
  const query = safeText(req.query?.q,100);
  if (!["fdroid","github","gitlab"].includes(provider)) return json(res,400,{error:"منبع پشتیبانی نمی‌شود."});
  if (query.length < 2) return json(res,400,{error:"عبارت جستجو باید دست‌کم دو حرف باشد."});
  try {
    let apps = [];
    if (provider === "fdroid") {
      const data = await getJson(SOURCES.fdroid + "?q=" + encodeURIComponent(query));
      apps = fdroidRows(data);
    } else if (provider === "github") apps = await githubRows(query);
    else apps = await gitlabRows(query);
    return json(res,200,{source:provider,query,apps,trust:"metadata_only",message:"نتایج برای کشف و نمایش هستند؛ هیچ فایل APK در این مرحله تأیید یا برای دانلود فعال نشده است."});
  } catch (error) {
    return json(res,502,{error:"دریافت اطلاعات از منبع اصلی ناموفق بود.",detail:safeText(error?.message,100),apps:[]});
  }
}

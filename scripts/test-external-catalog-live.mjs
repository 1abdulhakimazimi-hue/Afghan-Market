import assert from "node:assert/strict";
const headers = { Accept: "application/json", "User-Agent": "Afghan-Market-External-Catalog-QA/1.0" };
async function json(url) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(20000), redirect: "error" });
  const type = response.headers.get("content-type") || "";
  assert.equal(response.ok, true, url + " HTTP " + response.status);
  assert.match(type, /json/i, url + " content-type " + type);
  return response.json();
}
const fdroid = await json("https://search.f-droid.org/api/search_apps?q=firefox");
const fdroidRows = Array.isArray(fdroid) ? fdroid : fdroid.apps || fdroid.results || fdroid.packages || fdroid.hits?.hits || [];
assert.ok(fdroidRows.length > 0, "F-Droid live search returned no recognizable app rows");
console.log("LIVE F-DROID OK:", fdroidRows.length, "rows");
const gh = await json("https://api.github.com/search/repositories?q=firefox%20android&sort=updated&per_page=5");
assert.ok(Array.isArray(gh.items) && gh.items.length > 0, "GitHub repository search returned no items");
const ghRepo = gh.items[0];
assert.match(ghRepo.html_url, /^https:\/\/github\.com\//);
const ghReleases = await json("https://api.github.com/repos/" + ghRepo.full_name + "/releases?per_page=1");
assert.ok(Array.isArray(ghReleases), "GitHub releases response is not an array");
if (ghReleases[0]) {
  assert.match(ghReleases[0].html_url, /^https:\/\/github\.com\//);
  for (const asset of ghReleases[0].assets || []) {
    if (asset.browser_download_url) assert.match(asset.browser_download_url, /^https:\/\/github\.com\//);
  }
}
console.log("LIVE GITHUB OK:", ghRepo.full_name, "release records:", ghReleases.length);
const gl = await json("https://gitlab.com/api/v4/projects?search=firefox&order_by=last_activity_at&sort=desc&per_page=5");
assert.ok(Array.isArray(gl) && gl.length > 0, "GitLab project search returned no projects");
const glProject = gl[0];
assert.match(glProject.web_url, /^https:\/\/gitlab\.com\//);
const glReleaseUrl = "https://gitlab.com/api/v4/projects/" + encodeURIComponent(glProject.id) + "/releases?per_page=1";
const glReleaseResponse = await fetch(glReleaseUrl, { headers, signal: AbortSignal.timeout(20000), redirect: "error" });
let glReleaseCount = 0;
if (glReleaseResponse.ok) {
  const glReleases = await glReleaseResponse.json();
  assert.ok(Array.isArray(glReleases), "GitLab releases response is not an array");
  glReleaseCount = glReleases.length;
  if (glReleases[0]?._links?.self) assert.match(glReleases[0]._links.self, /^https:\/\/gitlab\.com\//);
} else if ([403,429].includes(glReleaseResponse.status)) {
  console.log("LIVE GITLAB RELEASE API RESTRICTED:", glReleaseResponse.status, "project search succeeded; release endpoint blocked/rate-limited from this runner");
} else {
  throw new Error("GitLab releases endpoint HTTP " + glReleaseResponse.status);
}
console.log("LIVE GITLAB OK:", glProject.path_with_namespace, "release records:", glReleaseCount);
console.log("Live source smoke tests passed. No APK fetched, stored, or enabled for download.");

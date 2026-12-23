const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function allowedReleaseHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return host === "github.com" ||
    host === "release-assets.githubusercontent.com" ||
    host === "objects.githubusercontent.com" ||
    host === "github-releases.githubusercontent.com" ||
    host.endsWith(".githubusercontent.com");
}

export function validReleaseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname.toLowerCase() === "github.com" &&
      !url.username && !url.password &&
      (!url.port || url.port === "443") &&
      /^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/releases\/download\/[A-Za-z0-9_.-]+\/[^/]+\.apk$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function validRedirectTarget(url) {
  return url.protocol === "https:" &&
    allowedReleaseHost(url.hostname) &&
    !url.username && !url.password &&
    (!url.port || url.port === "443");
}

export async function fetchRelease(value, { headers = {}, fetchImpl = fetch, maxRedirects = 5 } = {}) {
  if (!validReleaseUrl(value)) throw new TypeError("Invalid GitHub release URL");
  let current = new URL(value);

  for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
    if (!validRedirectTarget(current)) throw new TypeError("Untrusted release redirect host");
    const response = await fetchImpl(current, {
      method: "GET",
      headers,
      redirect: "manual"
    });

    if (!REDIRECT_STATUSES.has(response.status)) return response;

    const location = response.headers?.get("location");
    try { await response.body?.cancel(); } catch {}
    if (!location) throw new Error("Release redirect did not include a location");
    if (redirects === maxRedirects) throw new Error("Too many release redirects");

    const next = new URL(location, current);
    if (!validRedirectTarget(next)) throw new TypeError("Untrusted release redirect target");
    current = next;
  }

  throw new Error("Too many release redirects");
}

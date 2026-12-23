import assert from "node:assert/strict";
import { fetchRelease, validReleaseUrl } from "../lib/server/release-download.js";

const start = "https://github.com/example/app/releases/download/v1/app.apk";
assert.equal(validReleaseUrl(start), true);
for (const value of [
  "http://github.com/example/app/releases/download/v1/app.apk",
  "https://github.com.evil.test/example/app/releases/download/v1/app.apk",
  "https://github.com/example/app/archive/v1/app.apk",
  "https://user@github.com/example/app/releases/download/v1/app.apk",
  "https://github.com:8443/example/app/releases/download/v1/app.apk"
]) assert.equal(validReleaseUrl(value), false, value);

const calls = [];
const response = await fetchRelease(start, {
  headers: { Range: "bytes=10-" },
  fetchImpl: async (url, options) => {
    calls.push({ url: String(url), options });
    if (calls.length === 1) return new Response(null, {
      status: 302,
      headers: { location: "https://release-assets.githubusercontent.com/download/app.apk" }
    });
    return new Response("test-bytes", { status: 206, headers: { "content-range": "bytes 10-19/20" } });
  }
});
assert.equal(response.status, 206);
assert.equal(calls.length, 2);
assert.equal(calls[0].options.redirect, "manual");
assert.equal(calls[1].options.headers.Range, "bytes=10-");

let requests = 0;
await assert.rejects(() => fetchRelease(start, {
  fetchImpl: async () => {
    requests += 1;
    return new Response(null, { status: 302, headers: { location: "https://127.0.0.1/admin" } });
  }
}), /Untrusted release redirect target/);
assert.equal(requests, 1, "untrusted redirect targets must never be fetched");

await assert.rejects(() => fetchRelease(start, {
  fetchImpl: async () => new Response(null, {
    status: 302,
    headers: { location: "https://attacker.githubusercontent.com/private.apk" }
  })
}), /Untrusted release redirect target/);


let redirectCount = 0;
await assert.rejects(() => fetchRelease(start, {
  maxRedirects: 1,
  fetchImpl: async () => {
    redirectCount += 1;
    return new Response(null, {
      status: 302,
      headers: { location: "https://release-assets.githubusercontent.com/next" }
    });
  }
}), /Too many release redirects/);
assert.equal(redirectCount, 2);
console.log("Release URL validation and redirect-safety tests passed.");

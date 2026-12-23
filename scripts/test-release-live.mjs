import assert from "node:assert/strict";
import { fetchRelease } from "../lib/server/release-download.js";
import { isApkZipHeader } from "../lib/server/apk-validation.js";

const url = "https://github.com/termux/termux-app/releases/download/v0.118.3/termux-app_v0.118.3%2Bgithub-debug_arm64-v8a.apk";
const response = await fetchRelease(url, {
  headers: { Range: "bytes=0-63", Accept: "application/octet-stream", "User-Agent": "Afghan-Market-QA" }
});
assert.equal(response.status, 206, "GitHub release must honor the byte range");
const contentRange = response.headers.get("content-range") || "";
assert.match(contentRange, /^bytes 0-63\/35106607$/i);
const bytes = new Uint8Array(await response.arrayBuffer());
assert.equal(bytes.length, 64);
assert.equal(isApkZipHeader(bytes), true);
console.log("Live GitHub APK release range request passed (64 bytes only).");

import assert from "node:assert/strict";
import { isApkZipHeader } from "../lib/server/apk-validation.js";

assert.equal(isApkZipHeader(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00])), true);
assert.equal(isApkZipHeader(new Uint8Array([0x50, 0x4b, 0x05, 0x06])), false);
assert.equal(isApkZipHeader(new Uint8Array([0x4d, 0x5a, 0x90, 0x00])), false);
assert.equal(isApkZipHeader(new Uint8Array([0x50, 0x4b, 0x03])), false);
assert.equal(isApkZipHeader(null), false);
console.log("APK ZIP signature validation tests passed.");

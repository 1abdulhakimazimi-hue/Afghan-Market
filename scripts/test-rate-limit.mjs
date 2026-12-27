import assert from "node:assert/strict";
import { clientIp, consumeRateLimit } from "../lib/server/rate-limit.js";

assert.equal(clientIp({ headers: { "x-real-ip": "192.0.2.8", "x-forwarded-for": "198.51.100.4" } }), "192.0.2.8");
assert.equal(clientIp({ headers: { "x-forwarded-for": "198.51.100.4, 203.0.113.9" }, socket: { remoteAddress: "203.0.113.9" } }), "203.0.113.9");
assert.equal(clientIp({ headers: { "x-forwarded-for": "198.51.100.4" } }), "unknown");
assert.equal(clientIp({ headers: { "x-real-ip": "not-an-ip" }, socket: { remoteAddress: "203.0.113.9" } }), "203.0.113.9");

let count = 0;
let cleanupCalls = 0;
const statements = [];
const fakeSql = async (parts, ...values) => {
  const statement = parts.join("?");
  statements.push({ statement, values });
  if (statement.startsWith("DELETE")) { cleanupCalls += 1; return []; }
  count += 1;
  return [{ request_count: count, retry_after_seconds: 900 }];
};

const first = await consumeRateLimit(fakeSql, "test-login", "user@example.test", 2, 900);
const second = await consumeRateLimit(fakeSql, "test-login", "user@example.test", 2, 900);
const third = await consumeRateLimit(fakeSql, "test-login", "user@example.test", 2, 900);
assert.equal(first.allowed, true);
assert.equal(second.allowed, true);
assert.equal(third.allowed, false);
assert.equal(third.retryAfterSeconds, 900);
assert.equal(cleanupCalls, 1);
assert.ok(statements.some(item => item.statement.includes("ON CONFLICT (bucket_key) DO UPDATE")));
assert.ok(!statements.some(item => item.values.includes("user@example.test")), "raw email must not be stored in rate-limit keys");
process.stdout.write("Rate-limit unit checks passed.\n");
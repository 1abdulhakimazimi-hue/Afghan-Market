import test from "node:test";
import assert from "node:assert/strict";
import { clientIp, rateLimitKey, enforceRateLimit } from "../lib/server/http.js";

test("clientIp prefers Vercel real IP and falls back safely", () => {
  assert.equal(clientIp({ headers: { "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.2" } }), "203.0.113.7");
  assert.equal(clientIp({ headers: { "x-forwarded-for": "198.51.100.2, 10.0.0.1" } }), "198.51.100.2");
  assert.equal(clientIp({ headers: {} }), "unknown");
});

test("rate limit keys are stable, scoped and hashed", () => {
  const req = { headers: { "x-real-ip": "203.0.113.7" } };
  const key = rateLimitKey(req, "login");
  assert.equal(key, rateLimitKey(req, "login"));
  assert.notEqual(key, rateLimitKey(req, "register"));
  assert.match(key, /^[a-f0-9]{64}$/);
});

test("enforceRateLimit returns the database decision and retry delay", async () => {
  let captured;
  const sql = async (strings, ...values) => { captured = { query: strings.join("?"), values }; return [{ allowed: false, retry_after: 37 }]; };
  const result = await enforceRateLimit(sql, { headers: { "x-real-ip": "203.0.113.7" } }, "login", 5, 900);
  assert.equal(result.allowed, false);
  assert.equal(result.retryAfter, 37);
  assert.match(captured.query, /INSERT INTO api_rate_limits/);
  assert.equal(typeof captured.values[0], "string");
});

test("enforceRateLimit accepts requests under the configured threshold", async () => {
  const sql = async () => [{ allowed: true, retry_after: 12 }];
  const result = await enforceRateLimit(sql, { headers: { "x-real-ip": "203.0.113.8" } }, "register", 5, 3600);
  assert.equal(result.allowed, true);
  assert.equal(result.retryAfter, 12);
});

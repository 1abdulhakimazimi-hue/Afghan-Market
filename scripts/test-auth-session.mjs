import assert from "node:assert/strict";
import handler from "../api/auth/session.js";

function response() {
  const headers = {};
  return {
    headers,
    statusCode: 0,
    body: "",
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { headers[name] = value; return this; },
    end(body = "") { this.body = body; return this; }
  };
}

const blocked = response();
await handler({ method: "DELETE", headers: { host: "qa.example.test", origin: "https://evil.example.test" } }, blocked);
assert.equal(blocked.statusCode, 403);
assert.equal(blocked.headers["Set-Cookie"], undefined);

const accepted = response();
await handler({ method: "DELETE", headers: { host: "qa.example.test", origin: "https://qa.example.test" } }, accepted);
assert.equal(accepted.statusCode, 200);
assert.match(accepted.headers["Set-Cookie"], /Max-Age=0/);

const session = response();
await handler({ method: "GET", headers: { host: "qa.example.test" } }, session);
assert.equal(session.statusCode, 200);
assert.equal(JSON.parse(session.body).authenticated, false);

console.log("Auth session same-origin and logout tests passed.");

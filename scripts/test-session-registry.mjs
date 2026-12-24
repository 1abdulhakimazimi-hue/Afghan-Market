import assert from "node:assert/strict";
import { createAuthSession, hasActiveAuthSession, revokeAuthSession } from "../lib/server/sessions.js";

const sessions = new Map();
const fakeSql = async (parts, ...values) => {
  const statement = parts.join("?");
  if (statement.includes("INSERT INTO auth_sessions")) {
    sessions.set(values[0], {
      jti: values[0], user_id: values[1], role: values[2],
      email: values[3], expires_at: new Date(values[4]), revoked_at: null
    });
    return [];
  }
  if (statement.includes("SELECT jti FROM auth_sessions")) {
    const row = sessions.get(values[0]);
    if (!row || row.revoked_at || row.expires_at <= new Date()) return [];
    if (statement.includes("user_id = ?")) {
      return row.role === "user" && row.user_id === values[1] && row.email === values[2] ? [{ jti: row.jti }] : [];
    }
    return row.role === "admin" && row.user_id === null && row.email === values[1] ? [{ jti: row.jti }] : [];
  }
  if (statement.includes("UPDATE auth_sessions")) {
    const row = sessions.get(values[0]);
    if (!row || row.revoked_at) return [];
    row.revoked_at = new Date();
    return [{ jti: row.jti }];
  }
  throw new Error("Unexpected fake SQL statement");
};

const userId = "3b8f5a1a-5a5a-4b8e-9f4d-111111111111";
const userExpiry = new Date(Date.now() + 60_000);
const userJti = await createAuthSession(fakeSql, { userId, role: "user", email: "QA-USER@example.invalid", expiresAt: userExpiry });
assert.match(userJti, /^[0-9a-f-]{36}$/i);
const userPayload = { jti: userJti, sub: userId, role: "user", email: "qa-user@example.invalid" };
assert.equal(await hasActiveAuthSession(fakeSql, userPayload, "user"), true);
assert.equal(await hasActiveAuthSession(fakeSql, { ...userPayload, role: "admin" }, "user"), false);
assert.equal(await revokeAuthSession(fakeSql, userPayload), true);
assert.equal(await hasActiveAuthSession(fakeSql, userPayload, "user"), false);
assert.equal(await revokeAuthSession(fakeSql, userPayload), false);

const adminExpiry = new Date(Date.now() + 60_000);
const adminJti = await createAuthSession(fakeSql, { role: "admin", email: "qa-admin@example.invalid", expiresAt: adminExpiry });
const adminPayload = { jti: adminJti, role: "admin", email: "qa-admin@example.invalid" };
assert.equal(await hasActiveAuthSession(fakeSql, adminPayload, "admin"), true);
assert.equal(await hasActiveAuthSession(fakeSql, { ...adminPayload, email: "attacker@example.invalid" }, "admin"), false);
await revokeAuthSession(fakeSql, adminPayload);
assert.equal(await hasActiveAuthSession(fakeSql, adminPayload, "admin"), false);

const expiredJti = await createAuthSession(fakeSql, {
  userId, role: "user", email: "expired@example.invalid",
  expiresAt: new Date(Date.now() - 60_000)
});
assert.equal(await hasActiveAuthSession(fakeSql, {
  jti: expiredJti, sub: userId, role: "user", email: "expired@example.invalid"
}, "user"), false);
process.stdout.write("Revocable auth-session registry tests passed.\n");

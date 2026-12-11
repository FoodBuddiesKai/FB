import { HttpError, base64UrlToBytes, bytesToBase64Url, json, readJson, sha256Hex } from "./http.mjs";

const SESSION_DAYS = 90;
const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_KEYS_URL = "https://appleid.apple.com/auth/keys";
let appleKeys = null; // { fetchedAt, keys }

async function appleKey(kid, fetchImpl) {
  const fresh = appleKeys && Date.now() - appleKeys.fetchedAt < 3600_000;
  if (!fresh || !appleKeys.keys.some(k => k.kid === kid)) {
    const response = await fetchImpl(APPLE_KEYS_URL);
    if (!response.ok) throw new HttpError("apple_unavailable", 503);
    appleKeys = { fetchedAt: Date.now(), keys: (await response.json()).keys || [] };
  }
  return appleKeys.keys.find(k => k.kid === kid) || null;
}

export function resetAppleKeyCache() { appleKeys = null; }

// Verifies the identity token the iOS app receives from Sign in with Apple.
export async function verifyAppleToken(token, audience, fetchImpl = fetch) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3) throw new HttpError("invalid_token", 401);
  let header, claims;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1])));
  } catch { throw new HttpError("invalid_token", 401); }
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new HttpError("invalid_token", 401);
  const jwk = await appleKey(header.kid, fetchImpl);
  if (!jwk) throw new HttpError("invalid_token", 401);
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, base64UrlToBytes(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!valid) throw new HttpError("invalid_token", 401);
  const now = Math.floor(Date.now() / 1000);
  const audiences = String(audience || "").split(",").map(v => v.trim()).filter(Boolean);
  if (claims.iss !== APPLE_ISSUER || !audiences.includes(claims.aud) || !(claims.exp > now) || typeof claims.sub !== "string")
    throw new HttpError("invalid_token", 401);
  return claims;
}

async function createSession(database, userId) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = bytesToBase64Url(bytes);
  const now = Date.now();
  await database.prepare(`INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)`)
    .bind(await sha256Hex(token), userId, now, now + SESSION_DAYS * 86400_000).run();
  return token;
}

function cleanName(value) {
  return typeof value === "string" ? value.trim().slice(0, 24) : "";
}

async function upsertUser(database, column, subject, nickname) {
  const existing = await database.prepare(`SELECT id, deleted_at, banned_at FROM users WHERE ${column} = ?1`).bind(subject).first();
  if (existing?.banned_at) throw new HttpError("account_suspended", 403);
  if (existing && !existing.deleted_at) return existing.id;
  if (existing) {
    // A deleted account that signs in again starts fresh under a new ID.
    await database.prepare(`UPDATE users SET ${column} = NULL WHERE id = ?1`).bind(existing.id).run();
  }
  const id = crypto.randomUUID();
  await database.prepare(`INSERT INTO users (id, ${column}, nickname, created_at) VALUES (?1, ?2, ?3, ?4)`)
    .bind(id, subject, nickname, Date.now()).run();
  return id;
}

export async function signInWithApple(request, env, database, fetchImpl = fetch) {
  const input = await readJson(request);
  const claims = await verifyAppleToken(input?.identityToken, env.APPLE_BUNDLE_ID, fetchImpl);
  const userId = await upsertUser(database, "apple_sub", claims.sub, cleanName(input?.fullName));
  return json({ token: await createSession(database, userId), userId });
}

// Local development and automated tests only. Disabled unless DEV_LOGIN is "1".
export async function signInForDevelopment(request, env, database) {
  if (env.DEV_LOGIN !== "1") throw new HttpError("not_found", 404);
  const input = await readJson(request);
  const name = cleanName(input?.name);
  if (!name) throw new HttpError("invalid_name", 400);
  const userId = await upsertUser(database, "dev_login", name, name);
  return json({ token: await createSession(database, userId), userId });
}

// Returns the signed-in user ID or null. Never trusts client-supplied user IDs.
export async function authenticate(request, database) {
  const header = request.headers.get("Authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(header);
  if (!match) return null;
  const row = await database.prepare(`SELECT s.user_id FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?1 AND s.expires_at > ?2 AND u.deleted_at IS NULL AND u.banned_at IS NULL`).bind(await sha256Hex(match[1]), Date.now()).first();
  return row?.user_id || null;
}

export async function signOut(request, database) {
  const match = /^Bearer (.+)$/.exec(request.headers.get("Authorization") || "");
  if (match) await database.prepare(`DELETE FROM sessions WHERE token_hash = ?1`).bind(await sha256Hex(match[1])).run();
  return json({ ok: true });
}

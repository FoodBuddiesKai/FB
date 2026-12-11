export function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders
    }
  });
}

export const error = (code, status, extra = {}) => json({ error: code, ...extra }, status);

export class HttpError extends Error {
  constructor(code, status, extra = {}) { super(code); this.code = code; this.status = status; this.extra = extra; }
}

const MAX_JSON = 64 * 1024;

export async function readJson(request, maxBytes = MAX_JSON) {
  const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw new HttpError("json_required", 415);
  if (Number(request.headers.get("Content-Length") || 0) > maxBytes) throw new HttpError("too_large", 413);
  const raw = await request.text();
  if (raw.length > maxBytes) throw new HttpError("too_large", 413);
  try { return JSON.parse(raw); } catch { throw new HttpError("invalid_json", 400); }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function db(env) {
  if (!env?.DB) throw new HttpError("temporarily_unavailable", 503);
  return typeof env.DB.withSession === "function" ? env.DB.withSession("first-primary") : env.DB;
}

export function bytesToBase64Url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

export function base64ToBytes(value) {
  if (typeof value !== "string" || !value.length || value.length % 4 !== 0) return null;
  try { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); } catch { return null; }
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function isAdmin(env, userId) {
  return Boolean(userId) && String(env.ADMIN_IDS || "").split(",").map(v => v.trim()).filter(Boolean).includes(userId);
}

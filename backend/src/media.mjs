// Photos are stored in R2 under unguessable keys and served from /media/<key>.
import { HttpError, base64ToBytes } from "./http.mjs";

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

export function isJpeg(bytes) {
  return bytes && bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 &&
    bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
}

export function decodePhoto(value, maxBytes = MAX_PHOTO_BYTES) {
  if (value == null) return null;
  const data = typeof value === "object" ? value.data : value;
  const bytes = base64ToBytes(data);
  if (!bytes || bytes.length > maxBytes || !isJpeg(bytes)) throw new HttpError("invalid_photo", 400);
  return bytes;
}

export async function storePhoto(env, folder, bytes) {
  const key = `${folder}/${crypto.randomUUID()}.jpg`;
  if (env.MEDIA) {
    await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } });
  } else if (env.DB) {
    // Without R2, photos live in D1 (each row is well under D1's 2 MB limit).
    await env.DB.prepare(`INSERT INTO media (key, bytes, created_at) VALUES (?1, ?2, ?3)`).bind(key, bytes, Date.now()).run();
  } else {
    throw new HttpError("temporarily_unavailable", 503);
  }
  return key;
}

export async function deletePhotos(env, keys) {
  const list = keys.filter(Boolean);
  if (!list.length) return;
  if (env.MEDIA) await env.MEDIA.delete(list);
  if (env.DB) await env.DB.batch(list.map(key => env.DB.prepare(`DELETE FROM media WHERE key = ?1`).bind(key)));
}

export const mediaURL = key => key ? "/media/" + key : null;

export async function serveMedia(env, key) {
  if (!/^(p|a|i)\/[0-9a-f-]{36}\.jpg$/.test(key)) return new Response("Not found", { status: 404 });
  let body = null;
  if (env.MEDIA) body = (await env.MEDIA.get(key))?.body ?? null;
  if (!body && env.DB) {
    const bytes = await env.DB.prepare(`SELECT bytes FROM media WHERE key = ?1`).bind(key).first("bytes");
    if (bytes != null) body = new Uint8Array(bytes);
  }
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(body, { headers: {
    "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
}

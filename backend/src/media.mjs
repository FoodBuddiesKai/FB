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
  if (!env.MEDIA) throw new HttpError("temporarily_unavailable", 503);
  const key = `${folder}/${crypto.randomUUID()}.jpg`;
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } });
  return key;
}

export async function deletePhotos(env, keys) {
  const list = keys.filter(Boolean);
  if (list.length && env.MEDIA) await env.MEDIA.delete(list);
}

export const mediaURL = key => key ? "/media/" + key : null;

export async function serveMedia(env, key) {
  if (!/^(p|a|i)\/[0-9a-f-]{36}\.jpg$/.test(key)) return new Response("Not found", { status: 404 });
  const object = env.MEDIA && await env.MEDIA.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, { headers: {
    "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
}

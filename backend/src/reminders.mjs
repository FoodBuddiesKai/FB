// 提醒大厅: per-run group chat with admin arrival notices. Ported from the handoff reference
// (worker/reminders.mjs); identity now comes from the session and names from user profiles.
import { HttpError, UUID, json, readJson, isAdmin } from "./http.mjs";
import { CAMPUS, RUN } from "./menu.mjs";
import { forDay, openRun } from "./schedule.mjs";
import { mediaURL } from "./media.mjs";
import { blockedIds, assertCleanText } from "./moderation.mjs";

const PHOTO_BYTES = 350 * 1024;

// A JPEG must contain a frame and at least one scan; dimensions are capped at 2048.
export function isHallJpeg(bytes) {
  if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216) return false;
  let at = 2, components = 0, scanned = false, inScan = false;
  while (at < bytes.length) {
    if (inScan) while (at < bytes.length && bytes[at] !== 255) at++;
    if (bytes[at++] !== 255) return false;
    while (bytes[at] === 255) at++;
    const marker = bytes[at++];
    if (inScan && (marker === 0 || (marker >= 208 && marker <= 215))) continue;
    inScan = false;
    if (marker === 217) return scanned && at === bytes.length;
    if (!marker || marker === 216 || (marker >= 208 && marker <= 215) || at + 2 > bytes.length) return false;
    const size = bytes[at] * 256 + bytes[at + 1];
    if (size < 2 || at + size > bytes.length) return false;
    if ([192, 193, 194].includes(marker)) {
      if (components || size < 11 || bytes[at + 2] !== 8) return false;
      const height = bytes[at + 3] * 256 + bytes[at + 4];
      const width = bytes[at + 5] * 256 + bytes[at + 6];
      components = bytes[at + 7];
      if (!width || !height || width > 2048 || height > 2048 || ![1, 3, 4].includes(components) || size !== 8 + 3 * components) return false;
    }
    if (marker === 218) {
      const count = bytes[at + 2];
      if (!components || !count || count > components || size !== 6 + 2 * count) return false;
      scanned = true; inScan = true;
    }
    at += size;
  }
  return false;
}

function decodeHallPhoto(photo) {
  if (photo?.mime !== "image/jpeg" || typeof photo.data !== "string" || !photo.data.length ||
      photo.data.length % 4 !== 0 || photo.data.length > 4 * Math.ceil(PHOTO_BYTES / 3)) return null;
  let binary;
  try { binary = atob(photo.data); } catch { return null; }
  if (!binary.length || binary.length > PHOTO_BYTES) return null;
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  return isHallJpeg(bytes) ? bytes : null;
}

function hallBody(input) {
  if (!input || !["arrival", "reply", "message"].includes(input.kind)) return null;
  if (typeof input.operationId !== "string" || !UUID.test(input.operationId)) return null;
  if (input.text != null && typeof input.text !== "string") return null;
  let photo = null;
  if (input.photo != null) {
    if (input.kind !== "message") return null;
    photo = decodeHallPhoto(input.photo);
    if (!photo) return null;
  }
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if ((!text && !photo) || text.length > (input.kind === "arrival" ? 240 : 300)) return null;
  const pickup = input.kind === "arrival" && typeof input.pickup === "string" ? input.pickup.trim() : "";
  if (input.kind === "arrival" && (!pickup || pickup.length > 80)) return null;
  if (input.kind === "reply" && (typeof input.noticeId !== "string" || !UUID.test(input.noticeId))) return null;
  return { kind: input.kind, text, photo, pickup, operation: input.operationId.toLowerCase(),
    parent: input.kind === "reply" ? input.noticeId.toLowerCase() : null };
}

function scopeFor(url) {
  if (url.searchParams.get("campus") !== CAMPUS) throw new HttpError("not_found", 404);
  const day = url.searchParams.get("day");
  if (!forDay(day) || day > openRun().day) throw new HttpError("invalid_reminder", 400);
  return [CAMPUS, RUN, day];
}

async function readHall(env, database, actor, scope) {
  const { results } = await database.prepare(
    `SELECT h.id, h.actor_role, h.actor_id, h.body, h.created_at, h.kind, h.pickup, h.notice_id,
       h.photo IS NOT NULL AS has_photo, u.nickname, u.avatar_key
     FROM hall_entries h LEFT JOIN users u ON u.id = h.actor_id
     WHERE h.campus = ? AND h.run_id = ? AND h.service_day = ? AND h.removed_at IS NULL ORDER BY h.seq`
  ).bind(...scope).all();
  const blocked = await blockedIds(database, actor);
  const messages = [];
  const notices = new Map();
  for (const [index, row] of results.entries()) {
    if (blocked.has(row.actor_id)) continue;
    const name = row.actor_role === "admin" ? "管理员" : ((row.nickname || "").trim() || "饭搭子" + row.actor_id.slice(0, 4).toUpperCase());
    const item = { id: row.id, sequence: index + 1, authorName: name, authorKey: row.actor_id, authorRole: row.actor_role,
      avatarURL: mediaURL(row.avatar_key), isMine: row.actor_id === actor, text: row.body, createdAt: row.created_at };
    if (row.has_photo) { item.hasPhoto = true; item.photoURL = `/api/runs/${RUN}/reminders/photo?campus=${scope[0]}&day=${scope[2]}&id=${row.id}`; }
    if (row.kind === "arrival") notices.set(row.id, { ...item, pickup: row.pickup, replies: [] });
    else if (row.kind === "message") messages.push(item);
    else notices.get(row.notice_id)?.replies.push(item);
  }
  const viewer = { canReply: true, canPostArrival: isAdmin(env, actor) };
  return json({ viewer, notices: Array.from(notices.values()).reverse(), messages });
}

export async function hallPhoto(database, url) {
  const scope = scopeFor(url);
  const id = url.searchParams.get("id");
  if (typeof id !== "string" || !UUID.test(id)) throw new HttpError("not_found", 404);
  const photo = await database.prepare(`SELECT photo FROM hall_entries WHERE campus = ? AND run_id = ? AND service_day = ?
    AND id = ? AND kind = 'message' AND photo IS NOT NULL AND removed_at IS NULL`).bind(...scope, id).first("photo");
  if (photo == null) throw new HttpError("not_found", 404);
  return new Response(new Uint8Array(photo), { headers: {
    "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}

export async function getHall(env, database, url, actor) {
  return readHall(env, database, actor, scopeFor(url));
}

export async function postHall(request, env, database, url, actor) {
  const scope = scopeFor(url);
  const input = hallBody(await readJson(request, 4 * Math.ceil(PHOTO_BYTES / 3) + 8192));
  if (!input) throw new HttpError("invalid_reminder", 400);
  const admin = isAdmin(env, actor);
  if (input.kind === "arrival" && !admin) throw new HttpError("forbidden", 403);
  assertCleanText(input.text);
  const now = Date.now();
  await database.prepare(`
    INSERT INTO hall_entries
      (id, campus, run_id, service_day, actor_id, actor_role, operation_id, kind, notice_id, pickup, body, created_at, photo)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13
    WHERE ?9 IS NULL OR EXISTS (
      SELECT 1 FROM hall_entries WHERE id = ?9 AND campus = ?2 AND run_id = ?3 AND service_day = ?4 AND kind = 'arrival'
    )
    ON CONFLICT(campus, run_id, service_day, actor_id, operation_id) DO NOTHING
  `).bind(crypto.randomUUID(), ...scope, actor, admin ? "admin" : "student", input.operation,
    input.kind, input.parent, input.pickup, input.text, now, input.photo).run();
  const entry = await database.prepare(`SELECT kind, notice_id, pickup, body, photo IS ? AS same_photo FROM hall_entries
    WHERE campus = ? AND run_id = ? AND service_day = ? AND actor_id = ? AND operation_id = ?`
  ).bind(input.photo, ...scope, actor, input.operation).first();
  if (!entry) throw new HttpError("not_found", 404);
  if (entry.kind !== input.kind || entry.notice_id !== input.parent || entry.pickup !== input.pickup ||
      entry.body !== input.text || !entry.same_photo)
    throw new HttpError("operation_conflict", 409);
  return readHall(env, database, actor, scope);
}

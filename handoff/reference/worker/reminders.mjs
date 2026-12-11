function hallViewer(env, actor) {
  // The gateway strips user-supplied identity headers before providing its verified account ID.
  const admins = String(env.REMINDER_ADMIN_IDS || "").split(",").map(value => value.trim());
  return { canReply: Boolean(actor), canPostArrival: Boolean(actor && admins.includes(actor)) };
}

const hallPhotoBytes = 350 * 1024;
const hallJsonBytes = 4 * Math.ceil(hallPhotoBytes / 3) + 8192;
const hallUuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// A canvas-normalized JPEG contains a frame and at least one scan. Read marker
// lengths without decompressing pixels, and cap dimensions before storing.
function isHallJpeg(bytes) {
  if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216) return false;
  let at = 2, components = 0, scanned = false, inScan = false;
  while (at < bytes.length) {
    if (inScan) {
      while (at < bytes.length && bytes[at] !== 255) at++;
    }
    if (bytes[at++] !== 255) return false;
    while (bytes[at] === 255) at++;
    const marker = bytes[at++];
    if (inScan && (marker === 0 || (marker >= 208 && marker <= 215))) continue;
    inScan = false;
    if (marker === 217) return scanned && at === bytes.length;
    if (!marker || marker === 216 || (marker >= 208 && marker <= 215) || at + 2 > bytes.length) return false;
    const size = bytes[at] * 256 + bytes[at + 1];
    if (size < 2 || at + size > bytes.length) return false;
    if ([192,193,194].includes(marker)) {
      if (components || size < 11 || bytes[at + 2] !== 8) return false;
      const height = bytes[at + 3] * 256 + bytes[at + 4];
      const width = bytes[at + 5] * 256 + bytes[at + 6];
      components = bytes[at + 7];
      if (!width || !height || width > 2048 || height > 2048 ||
          ![1,3,4].includes(components) || size !== 8 + 3 * components) return false;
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
      photo.data.length % 4 !== 0 || photo.data.length > 4 * Math.ceil(hallPhotoBytes / 3)) return null;
  const binary = atob(photo.data);
  if (!binary.length || binary.length > hallPhotoBytes || btoa(binary) !== photo.data) return null;
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  return isHallJpeg(bytes) ? bytes : null;
}

async function readHallInput(request) {
  if (Number(request.headers.get("Content-Length")) > hallJsonBytes) return { status: 413 };
  const reader = request.body?.getReader();
  if (!reader) return { status: 400 };
  const chunks = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > hallJsonBytes) { await reader.cancel(); return { status: 413 }; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const data = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes));
    if (length > 8192 && data?.photo == null) return { status: 413 };
    const input = hallBody(data);
    return input ? { input } : { status: 400 };
  } catch { return { status: 400 }; }
}

async function getHallPhoto(db, scope, id) {
  if (typeof id !== "string" || !hallUuid.test(id)) return asJson({error:"not_found"},404);
  const photo = await db.prepare(`SELECT photo FROM hall_entries
    WHERE campus = ? AND run_id = ? AND service_day = ? AND id = ? AND kind = 'message' AND photo IS NOT NULL`
  ).bind(...scope, id).first("photo");
  if (photo == null) return asJson({error:"not_found"},404);
  return new Response(new Uint8Array(photo), {headers:{
    "Content-Type":"image/jpeg", "Cache-Control":"private, no-store",
    "X-Content-Type-Options":"nosniff", "Cross-Origin-Resource-Policy":"same-origin"
  }});
}

async function readHall(db, actor, viewer, scope) {
  const { results } = await db.prepare(
    `SELECT id, actor_role, actor_id, body, created_at, kind, pickup, notice_id, photo IS NOT NULL AS has_photo
       FROM hall_entries WHERE campus = ? AND run_id = ? AND service_day = ? ORDER BY seq`
  ).bind(...scope).all();
  const messages = [];
  const notices = new Map();
  const authorKeys = new Map();
  const photoPath = API_PATH + "/reminders/photo?campus=" + encodeURIComponent(scope[0]) + "&day=" + scope[2];
  for (const [index, row] of results.entries()) {
    if (!authorKeys.has(row.actor_id)) authorKeys.set(row.actor_id, row.id);
    const item = { id: row.id, sequence: index + 1, authorName: row.actor_role === "admin" ? "管理员" : "同学",
      authorKey: authorKeys.get(row.actor_id), authorRole: row.actor_role, isMine: row.actor_id === actor, text: row.body, createdAt: row.created_at };
    if (row.has_photo) { item.hasPhoto = true; item.photoURL = photoPath + "&id=" + row.id; }
    if (row.kind === "arrival") notices.set(row.id, { ...item, pickup: row.pickup, replies: [] });
    else if (row.kind === "message") messages.push(item);
    else notices.get(row.notice_id)?.replies.push(item);
  }
  return asJson({ viewer, notices: Array.from(notices.values()).reverse(), messages });
}

function hallBody(input) {
  if (!input || !["arrival", "reply", "message"].includes(input.kind)) return null;
  if (typeof input.operationId !== "string" || !hallUuid.test(input.operationId)) return null;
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
  if (input.kind === "reply" && (typeof input.noticeId !== "string" || !hallUuid.test(input.noticeId))) return null;
  return { kind: input.kind, text, photo, pickup, operation: input.operationId, parent: input.kind === "reply" ? input.noticeId : null };
}

async function reminderRequest(request, env, url, photoOnly = false) {
  const allowed = photoOnly ? ["GET"] : ["GET", "POST"];
  if (!allowed.includes(request.method)) return new Response(null, { status: 405, headers: { Allow: allowed.join(", ") } });
  const actor = request.headers.get("oai-authenticated-user-id");
  if (!actor) return asJson({ error: "sign_in_required" }, 401);
  if (request.method === "POST" && request.headers.get("Origin") !== url.origin) return asJson({ error: "forbidden" }, 403);
  const campus = url.searchParams.get("campus");
  if (campus !== "umn") return asJson({ error: "not_found" }, 404);
  const day = url.searchParams.get("day");
  if (!PoolSchedule.forDay(day) || day > PoolSchedule.forTime().day) return asJson({ error: "invalid_reminder" }, 400);
  if (!env?.DB) return asJson({ error: "temporarily_unavailable" }, 503);
  const db = typeof env.DB.withSession === "function" ? env.DB.withSession("first-primary") : env.DB;
  const scope = [campus, RUN, day];
  if (photoOnly) return getHallPhoto(db, scope, url.searchParams.get("id"));
  const viewer = hallViewer(env, actor);
  if (request.method === "GET") return readHall(db, actor, viewer, scope);
  if ((request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase() !== "application/json")
    return asJson({ error: "invalid_reminder" }, 415);
  const {input,status} = await readHallInput(request);
  if (!input) return asJson({error:"invalid_reminder"},status);
  if (input.kind === "arrival" && !viewer.canPostArrival) return asJson({ error: "forbidden" }, 403);

  // A single conditional insert validates the parent in this run and makes request retries idempotent.
  await db.prepare(`
    INSERT INTO hall_entries
      (id, campus, run_id, service_day, actor_id, actor_role, operation_id, kind, notice_id, pickup, body, created_at, photo)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13
    WHERE ?9 IS NULL OR EXISTS (
      SELECT 1 FROM hall_entries WHERE id = ?9 AND campus = ?2 AND run_id = ?3 AND service_day = ?4 AND kind = 'arrival'
    )
    ON CONFLICT(campus, run_id, service_day, actor_id, operation_id) DO NOTHING
  `).bind(crypto.randomUUID(), ...scope, actor, viewer.canPostArrival ? "admin" : "student", input.operation,
    input.kind, input.parent, input.pickup, input.text, Date.now(), input.photo).run();
  const entry = await db.prepare(`SELECT kind, notice_id, pickup, body, photo IS ? AS same_photo FROM hall_entries
    WHERE campus = ? AND run_id = ? AND service_day = ? AND actor_id = ? AND operation_id = ?`
  ).bind(input.photo, ...scope, actor, input.operation).first();
  if (!entry) return asJson({ error: "not_found" }, 404);
  if (entry.kind !== input.kind || entry.notice_id !== input.parent || entry.pickup !== input.pickup || entry.body !== input.text || !entry.same_photo)
    return asJson({ error: "operation_conflict" }, 409);
  return readHall(db, actor, viewer, scope);
}

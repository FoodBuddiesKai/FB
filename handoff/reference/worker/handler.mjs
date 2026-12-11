const RUN = "umn-afternoon";
const API_PATH = "/api/runs/" + RUN;
const PRODUCT_COUNT = PoolMenu.length;
const STOP_COUNT = 3;

const snapshotSql = `
  WITH mine AS (
    SELECT sequence_id, quantities, pickup_stop
    FROM pool_participation
    WHERE run_id = ?1 AND participant_id = ?2
  )
  SELECT
    unixepoch('now') AS db_seconds,
    (SELECT COUNT(*) FROM pool_participation WHERE run_id = ?1) AS count,
    (SELECT sequence_id FROM mine) AS own_id,
    (SELECT COUNT(*) FROM pool_participation
     WHERE run_id = ?1 AND sequence_id < (SELECT sequence_id FROM mine)) AS own_index,
    (SELECT quantities FROM mine) AS quantities,
    (SELECT pickup_stop FROM mine) AS pickup_stop
`;

function asJson(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }
  });
}

function payload(row, schedule) {
  const joined = row.own_id !== null;
  // Phase and payment settlement use the same database second, even when a read
  // begun just before 09:00 reaches the Worker just after the deadline.
  const dbTime = row.db_seconds * 1000;
  const serverNow = Math.min(dbTime + 999, Math.max(Date.now(), dbTime));
  const phase = serverNow < schedule.cutoffAt ? "open" : row.count >= 10 ? "locked" : "cancelled";
  return {
    day: schedule.day,
    cutoffAt: schedule.cutoffAt,
    serverNow,
    phase,
    count: row.count,
    joined,
    index: joined ? row.own_index : null,
    quantities: joined ? JSON.parse(row.quantities) : null,
    stop: joined ? row.pickup_stop : null
  };
}

function validBasket(input) {
  return input && Array.isArray(input.quantities) && input.quantities.length === PRODUCT_COUNT &&
    input.quantities.every(q => Number.isInteger(q) && q >= 0 && q <= 30) &&
    input.quantities.some(q => q > 0) &&
    Number.isInteger(input.stop) && input.stop >= 0 && input.stop < STOP_COUNT;
}

async function groupRequest(request, env, url) {
  const method = request.method;
  if (!["GET", "PUT", "DELETE"].includes(method)) {
    return new Response(null, { status: 405, headers: { Allow: "GET, PUT, DELETE" } });
  }
  const participant = request.headers.get("oai-authenticated-user-id") || null;
  if (method !== "GET") {
    if (!participant) return asJson({ error: "sign_in_required" }, 401);
    if (request.headers.get("Origin") !== url.origin) return asJson({ error: "origin_required" }, 403);
  }
  if (!env?.DB) return asJson({ error: "temporarily_unavailable" }, 503);
  const today = PoolSchedule.forTime();
  const requestedDay = url.searchParams.get("day");
  if (requestedDay === null && method !== "GET") return asJson({ error: "day_required" }, 400);
  const schedule = requestedDay === null ? today : PoolSchedule.forDay(requestedDay);
  if (!schedule) return asJson({ error: "invalid_day" }, 400);
  if (schedule.day > today.day) return asJson({ error: "future_day" }, 409);
  // Preserve the original undated seats when adding dated runs.
  const runId = schedule.day === "2026-12-11" ? RUN : RUN + ":" + schedule.day;
  const db = env.DB;
  const session = typeof db.withSession === "function" ? db.withSession("first-primary") : db;
  if (method === "GET") return asJson((await readAccount(session, schedule, runId, participant)).view);

  if (Number(request.headers.get("Content-Length") || 0) > 4096) return asJson({error: "invalid_basket"}, 413);
  const raw = await request.text();
  if (raw.length > 4096) return asJson({error: "invalid_basket"}, 413);
  if (method === "DELETE" && !raw.trim()) return leaveUnpaid(session, schedule, runId, participant);
  const contentType = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") return asJson({error: "json_required"}, 415);
  let input;
  try { input = JSON.parse(raw); } catch { return asJson({error: "invalid_basket"}, 400); }
  if (method === "PUT" && !validBasket(input)) return asJson({error: "invalid_basket"}, 400);
  if (!validAuthorization(input?.payment)) return asJson({error: "payment_confirmation_required"}, 428);
  return changePayment(session, method, input, schedule, runId, participant);
}

function assetRequest(request, url) {
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const key = url.pathname === "/" ? "/index.html" : url.pathname;
  if (!Object.prototype.hasOwnProperty.call(ASSET_MAP, key)) return new Response("Not found", { status: 404 });
  const asset = ASSET_MAP[key];
  const headers = {
    "Content-Type": asset.type,
    "Cache-Control": "private, no-cache",
    "X-Content-Type-Options": "nosniff",
    ETag: asset.etag
  };
  if (request.headers.get("If-None-Match") === asset.etag) return new Response(null, { status: 304, headers });
  if (request.method === "HEAD") return new Response(null, { headers });
  const binary = atob(asset.body);
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  return new Response(bytes, { headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === API_PATH + "/reminders/photo") return await reminderRequest(request, env, url, true);
      if (url.pathname === API_PATH + "/reminders") return await reminderRequest(request, env, url);
      if (url.pathname === API_PATH) return await groupRequest(request, env, url);
      return assetRequest(request, url);
    }
    catch { return asJson({ error: "temporarily_unavailable" }, 503); }
  }
};

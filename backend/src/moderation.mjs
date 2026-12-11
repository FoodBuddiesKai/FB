// App Store guideline 1.2 (user-generated content): terms acceptance, a basic objectionable-content
// filter, reporting, blocking and admin removal. Extend BLOCKED_TERMS for your community.
import { HttpError, json, readJson, isAdmin } from "./http.mjs";

const BLOCKED_TERMS = [
  "fuck", "shit", "bitch", "nigger", "faggot", "cunt", "retard",
  "傻逼", "操你", "草泥马", "去死", "婊子", "畜生", "尼玛"
];

export function assertCleanText(...texts) {
  const joined = texts.filter(Boolean).join(" ").toLowerCase();
  if (BLOCKED_TERMS.some(term => joined.includes(term))) throw new HttpError("content_rejected", 422);
}

export async function assertCanPost(database, userId) {
  const user = await database.prepare(`SELECT terms_accepted_at FROM users WHERE id = ?1`).bind(userId).first();
  if (!user?.terms_accepted_at) throw new HttpError("terms_required", 403);
}

export async function blockedIds(database, userId) {
  if (!userId) return new Set();
  const { results } = await database.prepare(`SELECT blocked_id FROM blocks WHERE user_id = ?1`).bind(userId).all();
  return new Set(results.map(r => r.blocked_id));
}

const TARGETS = { post: "posts", comment: "comments", hall: "hall_entries", user: "users" };

export async function report(request, database, userId) {
  const input = await readJson(request);
  const type = input?.targetType;
  const reason = typeof input?.reason === "string" ? input.reason.trim().slice(0, 500) : "";
  if (!TARGETS[type] || typeof input.targetId !== "string" || !input.targetId || !reason)
    throw new HttpError("invalid_report", 400);
  const exists = await database.prepare(`SELECT 1 FROM ${TARGETS[type]} WHERE id = ?1`).bind(input.targetId).first();
  if (!exists) throw new HttpError("not_found", 404);
  await database.prepare(`INSERT INTO reports (reporter_id, target_type, target_id, reason, created_at)
    VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO NOTHING`).bind(userId, type, input.targetId, reason, Date.now()).run();
  return json({ ok: true });
}

export async function block(request, database, userId) {
  const input = await readJson(request);
  const target = input?.userId;
  if (typeof target !== "string" || target === userId) throw new HttpError("invalid_block", 400);
  const exists = await database.prepare(`SELECT 1 FROM users WHERE id = ?1`).bind(target).first();
  if (!exists) throw new HttpError("not_found", 404);
  await database.prepare(`INSERT INTO blocks (user_id, blocked_id, created_at) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING`)
    .bind(userId, target, Date.now()).run();
  return json({ ok: true });
}

export async function unblock(database, userId, target) {
  await database.prepare(`DELETE FROM blocks WHERE user_id = ?1 AND blocked_id = ?2`).bind(userId, target).run();
  return json({ ok: true });
}

export async function listBlocks(database, userId) {
  const { results } = await database.prepare(`SELECT u.id, u.nickname FROM blocks b JOIN users u ON u.id = b.blocked_id
    WHERE b.user_id = ?1 ORDER BY b.created_at DESC`).bind(userId).all();
  return json({ users: results.map(r => ({ id: r.id, name: r.nickname || "饭搭子" })) });
}

// Admin: open reports with a preview of the reported content.
export async function listReports(env, database, userId) {
  if (!isAdmin(env, userId)) throw new HttpError("forbidden", 403);
  const { results } = await database.prepare(`SELECT * FROM reports WHERE status = 'open' ORDER BY id DESC LIMIT 100`).all();
  return json({ reports: results });
}

export async function resolveReport(env, database, userId, id, input) {
  if (!isAdmin(env, userId)) throw new HttpError("forbidden", 403);
  const row = await database.prepare(`SELECT * FROM reports WHERE id = ?1`).bind(Number(id)).first();
  if (!row) throw new HttpError("not_found", 404);
  const now = Date.now();
  const statements = [database.prepare(`UPDATE reports SET status = 'resolved' WHERE target_type = ?1 AND target_id = ?2`)
    .bind(row.target_type, row.target_id)];
  if (input?.remove && row.target_type !== "user") {
    statements.push(database.prepare(`UPDATE ${TARGETS[row.target_type]} SET removed_at = ?2 WHERE id = ?1`).bind(row.target_id, now));
  }
  if (input?.remove && row.target_type === "user") {
    statements.push(database.prepare(`UPDATE posts SET removed_at = ?2 WHERE author_id = ?1 AND removed_at IS NULL`).bind(row.target_id, now));
    statements.push(database.prepare(`DELETE FROM sessions WHERE user_id = ?1`).bind(row.target_id));
    statements.push(database.prepare(`UPDATE users SET banned_at = ?2 WHERE id = ?1`).bind(row.target_id, now));
  }
  await database.batch(statements);
  return json({ ok: true });
}

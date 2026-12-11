// Personal settings: nickname, avatar, DaDa outfit, terms acceptance, activity lists and account deletion.
import { HttpError, json, readJson, isAdmin } from "./http.mjs";
import { decodePhoto, deletePhotos, mediaURL, storePhoto } from "./media.mjs";
import { assertCleanText } from "./moderation.mjs";
import { postViews } from "./community.mjs";

const OUTFITS = ["classic", "sprout", "chef"];

export const displayName = (user) => (user?.nickname || "").trim() || ("饭搭子" + String(user?.id || "").slice(0, 4).toUpperCase());

export async function me(env, database, userId) {
  const user = await database.prepare(`SELECT * FROM users WHERE id = ?1`).bind(userId).first();
  if (!user) throw new HttpError("not_found", 404);
  return json({
    id: user.id,
    nickname: user.nickname,
    displayName: displayName(user),
    avatarURL: mediaURL(user.avatar_key),
    outfit: user.outfit,
    termsAccepted: Boolean(user.terms_accepted_at),
    isAdmin: isAdmin(env, user.id)
  });
}

export async function updateMe(request, env, database, userId) {
  const input = await readJson(request);
  const sets = [], values = [];
  if (input?.nickname !== undefined) {
    if (typeof input.nickname !== "string" || [...input.nickname.trim()].length > 24) throw new HttpError("invalid_nickname", 400);
    assertCleanText(input.nickname);
    sets.push("nickname = ?"); values.push(input.nickname.trim());
  }
  if (input?.outfit !== undefined) {
    if (!OUTFITS.includes(input.outfit)) throw new HttpError("invalid_outfit", 400);
    sets.push("outfit = ?"); values.push(input.outfit);
  }
  if (input?.acceptTerms === true) { sets.push("terms_accepted_at = COALESCE(terms_accepted_at, ?)"); values.push(Date.now()); }
  if (sets.length) {
    await database.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).bind(...values, userId).run();
  }
  return me(env, database, userId);
}

// Body: { photo: "<base64 JPEG, 256x256 centre crop>" } or { photo: null } to remove.
export async function setAvatar(request, env, database, userId) {
  const input = await readJson(request, 1024 * 1024);
  const old = await database.prepare(`SELECT avatar_key FROM users WHERE id = ?1`).bind(userId).first("avatar_key");
  let key = null;
  if (input?.photo != null) key = await storePhoto(env, "a", decodePhoto(input.photo, 512 * 1024));
  await database.prepare(`UPDATE users SET avatar_key = ?2 WHERE id = ?1`).bind(userId, key).run();
  await deletePhotos(env, [old]);
  return me(env, database, userId);
}

// GET /api/me/activity?kind=posts|likes
export async function activity(env, database, url, userId) {
  const kind = url.searchParams.get("kind");
  let rows;
  if (kind === "posts") {
    ({ results: rows } = await database.prepare(`SELECT * FROM posts WHERE author_id = ?1 AND removed_at IS NULL
      ORDER BY created_at DESC LIMIT 100`).bind(userId).all());
  } else if (kind === "likes") {
    ({ results: rows } = await database.prepare(`SELECT p.* FROM likes l JOIN posts p ON p.id = l.post_id
      WHERE l.user_id = ?1 AND p.removed_at IS NULL ORDER BY l.created_at DESC LIMIT 100`).bind(userId).all());
  } else throw new HttpError("invalid_kind", 400);
  return json({ posts: await postViews(database, rows, userId) });
}

// Account deletion (App Store guideline 5.1.1(v)). Money records are kept for accounting but
// unlinked from any personal data; open prepaid orders must be withdrawn first.
export async function deleteAccount(env, database, userId) {
  const open = await database.prepare(`SELECT 1 FROM pool_payments p WHERE p.participant_id = ?1
      AND p.kind IN ('prepay','edit') AND NOT EXISTS (SELECT 1 FROM pool_payments n WHERE n.participant_id = p.participant_id
      AND n.run_id = p.run_id AND n.revision > p.revision) LIMIT 1`).bind(userId).first();
  if (open) throw new HttpError("active_order", 409);
  const user = await database.prepare(`SELECT avatar_key FROM users WHERE id = ?1`).bind(userId).first();
  const { results: photos } = await database.prepare(`SELECT photo_key FROM posts WHERE author_id = ?1 AND photo_key IS NOT NULL
    UNION ALL SELECT i.photo_key FROM post_items i JOIN posts p ON p.id = i.post_id WHERE p.author_id = ?1 AND i.photo_key IS NOT NULL`)
    .bind(userId).all();
  const now = Date.now();
  await database.batch([
    database.prepare(`DELETE FROM sessions WHERE user_id = ?1`).bind(userId),
    database.prepare(`DELETE FROM likes WHERE user_id = ?1`).bind(userId),
    database.prepare(`DELETE FROM blocks WHERE user_id = ?1 OR blocked_id = ?1`).bind(userId),
    database.prepare(`UPDATE posts SET removed_at = ?2, body = '', photo_key = NULL WHERE author_id = ?1`).bind(userId, now),
    database.prepare(`UPDATE post_items SET photo_key = NULL, name = '' WHERE post_id IN (SELECT id FROM posts WHERE author_id = ?1)`).bind(userId),
    database.prepare(`UPDATE comments SET removed_at = ?2, body = '' WHERE author_id = ?1`).bind(userId, now),
    database.prepare(`UPDATE hall_entries SET removed_at = ?2, body = '', photo = NULL WHERE actor_id = ?1`).bind(userId, now),
    database.prepare(`UPDATE users SET deleted_at = ?2, apple_sub = NULL, google_sub = NULL, dev_login = NULL, nickname = '', avatar_key = NULL
      WHERE id = ?1`).bind(userId, now)
  ]);
  await deletePhotos(env, [user?.avatar_key, ...photos.map(p => p.photo_key)]);
  return json({ deleted: true });
}

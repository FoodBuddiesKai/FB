// 社区: 唠唠 (topic "meal", per run day) and 闲置 (topic "secondhand", campus-wide, multi-item listings).
import { HttpError, UUID, json, readJson, isAdmin } from "./http.mjs";
import { CAMPUS, MENU } from "./menu.mjs";
import { forDay } from "./schedule.mjs";
import { decodePhoto, deletePhotos, mediaURL, storePhoto } from "./media.mjs";
import { assertCanPost, assertCleanText, blockedIds } from "./moderation.mjs";

const ITEM_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_ITEMS = 20;
const PAGE = 30;

function author(row) {
  const name = (row.author_nickname || "").trim() || ("饭搭子" + String(row.author_id).slice(0, 4).toUpperCase());
  return { id: row.author_id, name, avatarURL: mediaURL(row.author_avatar) };
}

const postSelect = `SELECT p.*, u.nickname AS author_nickname, u.avatar_key AS author_avatar,
  (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
  (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.removed_at IS NULL) AS comment_count
  FROM posts p JOIN users u ON u.id = p.author_id`;

export async function postViews(database, rows, viewer) {
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const marks = ids.map((_, i) => "?" + (i + 2)).join(",");
  const [liked, items, counts] = await database.batch([
    database.prepare(`SELECT post_id FROM likes WHERE user_id = ?1 AND post_id IN (${marks})`).bind(viewer, ...ids),
    database.prepare(`SELECT * FROM post_items WHERE post_id IN (${marks.replace(/\?(\d+)/g, (_, n) => "?" + (n - 1))})
      ORDER BY post_id, position`).bind(...ids),
    database.prepare(`SELECT p.id, u.nickname AS author_nickname, u.avatar_key AS author_avatar,
      (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
      (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.removed_at IS NULL) AS comment_count
      FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id IN (${marks.replace(/\?(\d+)/g, (_, n) => "?" + (n - 1))})`).bind(...ids)
  ]);
  const likedSet = new Set(liked.results.map(r => r.post_id));
  const extra = new Map(counts.results.map(r => [r.id, r]));
  const itemsBy = new Map();
  for (const item of items.results) {
    if (!itemsBy.has(item.post_id)) itemsBy.set(item.post_id, []);
    itemsBy.get(item.post_id).push({ id: item.item_id, name: item.name, priceCents: item.price_cents,
      hasPhoto: Boolean(item.photo_key), photoURL: mediaURL(item.photo_key) });
  }
  return rows.map(row => {
    const e = extra.get(row.id) || row;
    return {
      id: row.id,
      topic: row.topic,
      authorId: row.author_id,
      author: author({ ...row, author_nickname: e.author_nickname, author_avatar: e.author_avatar }),
      owned: row.author_id === viewer,
      liked: likedSet.has(row.id),
      likeCount: e.like_count,
      commentCount: e.comment_count,
      text: row.body,
      productId: row.product_id,
      photoURL: mediaURL(row.photo_key),
      items: row.topic === "secondhand" ? (itemsBy.get(row.id) || []) : undefined,
      runDay: row.run_day,
      createdAt: row.created_at
    };
  });
}

// GET /api/posts?topic=meal&day=YYYY-MM-DD  |  /api/posts?topic=secondhand  (&before=<createdAt> for paging)
export async function listPosts(database, url, viewer) {
  const topic = url.searchParams.get("topic");
  const before = Number(url.searchParams.get("before")) || 8.64e15;
  const blocked = [...await blockedIds(database, viewer)];
  const notBlocked = blocked.length ? `AND p.author_id NOT IN (${blocked.map(() => "?").join(",")})` : "";
  let rows;
  if (topic === "meal") {
    const day = url.searchParams.get("day");
    if (!forDay(day)) throw new HttpError("invalid_day", 400);
    ({ results: rows } = await database.prepare(`${postSelect} WHERE p.topic = 'meal' AND p.campus = ? AND p.run_day = ?
      AND p.removed_at IS NULL AND p.created_at < ? ${notBlocked} ORDER BY p.created_at DESC LIMIT ${PAGE}`)
      .bind(CAMPUS, day, before, ...blocked).all());
  } else if (topic === "secondhand") {
    ({ results: rows } = await database.prepare(`${postSelect} WHERE p.topic = 'secondhand' AND p.campus = ?
      AND p.removed_at IS NULL AND p.created_at < ? ${notBlocked} ORDER BY p.created_at DESC LIMIT ${PAGE}`)
      .bind(CAMPUS, before, ...blocked).all());
  } else throw new HttpError("invalid_topic", 400);
  return json({ posts: await postViews(database, rows, viewer) });
}

async function visiblePost(database, id, viewer) {
  if (!UUID.test(id)) return null;
  const row = await database.prepare(`${postSelect} WHERE p.id = ?1 AND p.removed_at IS NULL`).bind(id).first();
  if (!row) return null;
  if ((await blockedIds(database, viewer)).has(row.author_id)) return null;
  return row;
}

export async function getPost(database, id, viewer) {
  const row = await visiblePost(database, id, viewer);
  if (!row) throw new HttpError("not_found", 404);
  return json({ post: (await postViews(database, [row], viewer))[0] });
}

function cleanItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) throw new HttpError("invalid_items", 400);
  const seen = new Set();
  return items.map((item, position) => {
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    if (!ITEM_ID.test(item?.id || "") || seen.has(item.id) || !name || [...name].length > 100 ||
        !Number.isSafeInteger(item.priceCents) || item.priceCents < 0 || item.priceCents > 99999999)
      throw new HttpError("invalid_items", 400);
    seen.add(item.id);
    return { id: item.id, name, priceCents: item.priceCents, position, photo: decodePhoto(item.photo) };
  });
}

// POST /api/posts
//  唠唠: { topic:"meal", day, operationId, text?, productId?, photo? }
//  闲置: { topic:"secondhand", operationId, text?, items:[{id,name,priceCents,photo?}] }
// Photos are base64 JPEGs. The post and every photo are written before it becomes visible.
export async function createPost(request, env, database, viewer) {
  await assertCanPost(database, viewer);
  const input = await readJson(request, 24 * 1024 * 1024);
  if (typeof input?.operationId !== "string" || !UUID.test(input.operationId)) throw new HttpError("invalid_post", 400);
  const operationId = input.operationId.toLowerCase();
  const prior = await database.prepare(`SELECT id FROM posts WHERE author_id = ?1 AND operation_id = ?2`).bind(viewer, operationId).first();
  if (prior) return getPost(database, prior.id, viewer);
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if ([...text].length > 1000) throw new HttpError("invalid_post", 400);
  const id = crypto.randomUUID();
  const now = Date.now();
  const stored = [];
  try {
    if (input.topic === "meal") {
      if (!forDay(input.day)) throw new HttpError("invalid_day", 400);
      const productId = input.productId ?? null;
      if (productId !== null && !MENU.some(m => m[0] === productId)) throw new HttpError("invalid_product", 400);
      const photo = decodePhoto(input.photo);
      if (!text && !photo) throw new HttpError("empty_post", 400);
      assertCleanText(text);
      const photoKey = photo ? await storePhoto(env, "p", photo) : null;
      if (photoKey) stored.push(photoKey);
      await database.prepare(`INSERT INTO posts (id, author_id, topic, campus, run_id, run_day, body, product_id, photo_key, operation_id, created_at)
        VALUES (?1, ?2, 'meal', ?3, 'umn-afternoon', ?4, ?5, ?6, ?7, ?8, ?9)`)
        .bind(id, viewer, CAMPUS, input.day, text, productId, photoKey, operationId, now).run();
    } else if (input.topic === "secondhand") {
      const items = cleanItems(input.items);
      assertCleanText(text, ...items.map(i => i.name));
      for (const item of items) {
        item.photoKey = item.photo ? await storePhoto(env, "i", item.photo) : null;
        if (item.photoKey) stored.push(item.photoKey);
      }
      await database.batch([
        database.prepare(`INSERT INTO posts (id, author_id, topic, campus, body, operation_id, created_at)
          VALUES (?1, ?2, 'secondhand', ?3, ?4, ?5, ?6)`).bind(id, viewer, CAMPUS, text, operationId, now),
        ...items.map(item => database.prepare(`INSERT INTO post_items (post_id, item_id, position, name, price_cents, photo_key)
          VALUES (?1, ?2, ?3, ?4, ?5, ?6)`).bind(id, item.id, item.position, item.name, item.priceCents, item.photoKey))
      ]);
    } else throw new HttpError("invalid_topic", 400);
  } catch (err) {
    await deletePhotos(env, stored); // roll back uploaded photos if the post was not saved
    throw err;
  }
  return getPost(database, id, viewer);
}

export async function deletePost(env, database, id, viewer) {
  const row = await database.prepare(`SELECT author_id FROM posts WHERE id = ?1 AND removed_at IS NULL`).bind(id).first();
  if (!row) throw new HttpError("not_found", 404);
  if (row.author_id !== viewer && !isAdmin(env, viewer)) throw new HttpError("forbidden", 403);
  await database.prepare(`UPDATE posts SET removed_at = ?2 WHERE id = ?1`).bind(id, Date.now()).run();
  return json({ ok: true });
}

export async function listComments(database, postId, viewer) {
  if (!(await visiblePost(database, postId, viewer))) throw new HttpError("not_found", 404);
  const blocked = await blockedIds(database, viewer);
  const { results } = await database.prepare(`SELECT c.*, u.nickname AS author_nickname, u.avatar_key AS author_avatar
    FROM comments c JOIN users u ON u.id = c.author_id WHERE c.post_id = ?1 AND c.removed_at IS NULL
    ORDER BY c.created_at`).bind(postId).all();
  return json({ comments: results.filter(r => !blocked.has(r.author_id)).map(r => ({
    id: r.id, postId: r.post_id, authorId: r.author_id, author: author(r), owned: r.author_id === viewer,
    text: r.body, itemId: r.item_id, itemName: r.item_name, createdAt: r.created_at })) });
}

// POST /api/posts/:id/comments { operationId, text, itemId? } — itemId asks about one listed item.
export async function addComment(request, database, postId, viewer) {
  await assertCanPost(database, viewer);
  const post = await visiblePost(database, postId, viewer);
  if (!post) throw new HttpError("not_found", 404);
  const input = await readJson(request);
  const text = typeof input?.text === "string" ? input.text.trim() : "";
  if (!text || [...text].length > 500 || typeof input.operationId !== "string" || !UUID.test(input.operationId))
    throw new HttpError("invalid_comment", 400);
  assertCleanText(text);
  let itemName = null;
  const itemId = input.itemId ?? null;
  if (itemId !== null) {
    itemName = await database.prepare(`SELECT name FROM post_items WHERE post_id = ?1 AND item_id = ?2`).bind(postId, itemId).first("name");
    if (itemName === null) throw new HttpError("invalid_item", 400);
  }
  await database.prepare(`INSERT INTO comments (id, post_id, author_id, body, item_id, item_name, operation_id, created_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT (author_id, operation_id) DO NOTHING`)
    .bind(crypto.randomUUID(), postId, viewer, text, itemId, itemName, input.operationId.toLowerCase(), Date.now()).run();
  return listComments(database, postId, viewer);
}

export async function deleteComment(env, database, id, viewer) {
  const row = await database.prepare(`SELECT author_id FROM comments WHERE id = ?1 AND removed_at IS NULL`).bind(id).first();
  if (!row) throw new HttpError("not_found", 404);
  if (row.author_id !== viewer && !isAdmin(env, viewer)) throw new HttpError("forbidden", 403);
  await database.prepare(`UPDATE comments SET removed_at = ?2 WHERE id = ?1`).bind(id, Date.now()).run();
  return json({ ok: true });
}

// PUT /api/posts/:id/like { liked: boolean } — idempotent, returns the updated post.
export async function setLike(request, database, postId, viewer) {
  const input = await readJson(request);
  if (typeof input?.liked !== "boolean") throw new HttpError("invalid_like", 400);
  if (!(await visiblePost(database, postId, viewer))) throw new HttpError("not_found", 404);
  if (input.liked) {
    await database.prepare(`INSERT INTO likes (user_id, post_id, created_at) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING`)
      .bind(viewer, postId, Date.now()).run();
  } else {
    await database.prepare(`DELETE FROM likes WHERE user_id = ?1 AND post_id = ?2`).bind(viewer, postId).run();
  }
  return getPost(database, postId, viewer);
}

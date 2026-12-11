import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, createSign } from "node:crypto";
import { harness, tinyJpeg, uuid } from "./harness.mjs";
import { resetAppleKeyCache } from "../src/auth.mjs";

const DAY = "2026-12-11";

function appleToken(privateKey, kid, claims) {
  const enc = obj => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const head = enc({ alg: "RS256", kid });
  const body = enc(claims);
  const sig = createSign("RSA-SHA256").update(head + "." + body).sign(privateKey).toString("base64url");
  return `${head}.${body}.${sig}`;
}

test("Google sign-in (Android): valid tokens sign in; wrong audience, issuer or unconfigured server fail", async t => {
  resetAppleKeyCache();
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "g1", alg: "RS256", use: "sig" };
  const h = harness(t);
  const claims = { iss: "https://accounts.google.com", aud: "web-client.apps.googleusercontent.com", sub: "google-user-1",
    given_name: "小麦", exp: Math.floor(h.now / 1000) + 600 };
  const off = await h.api("POST", "/api/auth/google", { body: { idToken: appleToken(privateKey, "g1", claims) } });
  assert.equal(off.status, 503);
  h.env.GOOGLE_CLIENT_IDS = "web-client.apps.googleusercontent.com";
  h.env.googleKeys = [jwk];
  const first = await h.api("POST", "/api/auth/google", { body: { idToken: appleToken(privateKey, "g1", claims) } });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const again = await h.api("POST", "/api/auth/google", { body: { idToken: appleToken(privateKey, "g1", claims) } });
  assert.equal(again.data.userId, first.data.userId);
  assert.equal((await h.api("GET", "/api/me", { token: first.data.token })).data.nickname, "小麦");
  const wrongAud = await h.api("POST", "/api/auth/google", { body: { idToken: appleToken(privateKey, "g1", { ...claims, aud: "other" }) } });
  assert.equal(wrongAud.status, 401);
  const appleIssuer = await h.api("POST", "/api/auth/google", { body: { idToken: appleToken(privateKey, "g1", { ...claims, iss: "https://appleid.apple.com" }) } });
  assert.equal(appleIssuer.status, 401);
  const deleted = await h.api("DELETE", "/api/me", { token: first.data.token });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.data));
  const fresh = await h.api("POST", "/api/auth/google", { body: { idToken: appleToken(privateKey, "g1", claims) } });
  assert.notEqual(fresh.data.userId, first.data.userId);
});

test("Sign in with Apple: valid tokens create one account per Apple user; forged ones fail", async t => {
  resetAppleKeyCache();
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
  const h = harness(t);
  h.env.appleKeys = [jwk];
  const claims = { iss: "https://appleid.apple.com", aud: "com.foodbudies.app", sub: "apple-user-1",
    exp: Math.floor(h.now / 1000) + 600 };
  const first = await h.api("POST", "/api/auth/apple", { body: { identityToken: appleToken(privateKey, "k1", claims), fullName: "小禾" } });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const again = await h.api("POST", "/api/auth/apple", { body: { identityToken: appleToken(privateKey, "k1", claims) } });
  assert.equal(again.data.userId, first.data.userId);
  const me = await h.api("GET", "/api/me", { token: first.data.token });
  assert.equal(me.data.nickname, "小禾");

  const wrongAudience = await h.api("POST", "/api/auth/apple", { body: { identityToken:
    appleToken(privateKey, "k1", { ...claims, aud: "com.other.app" }) } });
  assert.equal(wrongAudience.status, 401);
  const expired = await h.api("POST", "/api/auth/apple", { body: { identityToken:
    appleToken(privateKey, "k1", { ...claims, exp: Math.floor(h.now / 1000) - 1 }) } });
  assert.equal(expired.status, 401);
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const forged = await h.api("POST", "/api/auth/apple", { body: { identityToken: appleToken(other.privateKey, "k1", claims) } });
  assert.equal(forged.status, 401);
});

test("development login is disabled unless DEV_LOGIN=1", async t => {
  const h = harness(t, { env: { DEV_LOGIN: "0" } });
  const r = await h.api("POST", "/api/auth/dev", { body: { name: "x" } });
  assert.equal(r.status, 404);
});

test("profile: nickname, outfit, avatar, terms", async t => {
  const h = harness(t);
  const a = await h.login("alice");
  const updated = await h.api("PATCH", "/api/me", { token: a.token, body: { nickname: "小林", outfit: "chef", acceptTerms: true } });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.displayName, "小林");
  assert.equal(updated.data.outfit, "chef");
  assert.equal(updated.data.termsAccepted, true);
  const tooLong = await h.api("PATCH", "/api/me", { token: a.token, body: { nickname: "x".repeat(25) } });
  assert.equal(tooLong.status, 400);
  const avatar = await h.api("PUT", "/api/me/avatar", { token: a.token, body: { photo: tinyJpeg } });
  assert.match(avatar.data.avatarURL, /^\/media\/a\//);
  const served = await h.api("GET", avatar.data.avatarURL);
  assert.equal(served.status, 200);
  const removed = await h.api("PUT", "/api/me/avatar", { token: a.token, body: { photo: null } });
  assert.equal(removed.data.avatarURL, null);
  assert.equal(h.media.size, 0);
  const cleared = await h.api("PATCH", "/api/me", { token: a.token, body: { nickname: "" } });
  assert.match(cleared.data.displayName, /^饭搭子/);
});

test("community: posting requires accepting the terms; filter rejects abusive text", async t => {
  const h = harness(t);
  const a = await h.login("alice");
  const denied = await h.api("POST", "/api/posts", { token: a.token, body: { topic: "meal", day: DAY, operationId: uuid(), text: "hi" } });
  assert.equal(denied.status, 403);
  assert.equal(denied.data.error, "terms_required");
  await h.api("PATCH", "/api/me", { token: a.token, body: { acceptTerms: true } });
  const abusive = await h.api("POST", "/api/posts", { token: a.token, body: { topic: "meal", day: DAY, operationId: uuid(), text: "你是傻逼" } });
  assert.equal(abusive.status, 422);
});

test("唠唠 posts with photo and linked dish; likes; my posts and my likes", async t => {
  const h = harness(t);
  const a = await h.login("alice");
  const b = await h.login("bob");
  for (const u of [a, b]) await h.api("PATCH", "/api/me", { token: u.token, body: { acceptTerms: true } });
  const op = uuid();
  const created = await h.api("POST", "/api/posts", { token: a.token,
    body: { topic: "meal", day: DAY, operationId: op, text: "今天的盒饭好香", productId: "meal", photo: tinyJpeg } });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const post = created.data.post;
  assert.equal(post.productId, "meal");
  assert.match(post.photoURL, /^\/media\/p\//);
  const retry = await h.api("POST", "/api/posts", { token: a.token,
    body: { topic: "meal", day: DAY, operationId: op, text: "今天的盒饭好香", productId: "meal", photo: tinyJpeg } });
  assert.equal(retry.data.post.id, post.id);
  assert.equal(h.media.size, 1);

  const list = await h.api("GET", `/api/posts?topic=meal&day=${DAY}`, { token: b.token });
  assert.equal(list.data.posts.length, 1);
  assert.equal(list.data.posts[0].owned, false);
  const liked = await h.api("PUT", `/api/posts/${post.id}/like`, { token: b.token, body: { liked: true } });
  assert.equal(liked.data.post.likeCount, 1);
  assert.equal(liked.data.post.liked, true);
  await h.api("PUT", `/api/posts/${post.id}/like`, { token: b.token, body: { liked: true } });
  const likes = await h.api("GET", "/api/me/activity?kind=likes", { token: b.token });
  assert.equal(likes.data.posts.length, 1);
  assert.equal(likes.data.posts[0].likeCount, 1);
  await h.api("PUT", `/api/posts/${post.id}/like`, { token: b.token, body: { liked: false } });
  assert.equal((await h.api("GET", "/api/me/activity?kind=likes", { token: b.token })).data.posts.length, 0);
  assert.equal((await h.api("GET", "/api/me/activity?kind=posts", { token: a.token })).data.posts.length, 1);
});

test("闲置 multi-item listing, item questions, delete, block and report", async t => {
  const h = harness(t);
  const a = await h.login("alice");
  const b = await h.login("bob");
  for (const u of [a, b]) await h.api("PATCH", "/api/me", { token: u.token, body: { acceptTerms: true } });
  const created = await h.api("POST", "/api/posts", { token: a.token, body: { topic: "secondhand", operationId: uuid(),
    items: [{ id: "lamp", name: "台灯", priceCents: 800, photo: tinyJpeg }, { id: "book", name: "课本", priceCents: 500 },
      { id: "box", name: "收纳盒", priceCents: 0 }] } });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const post = created.data.post;
  assert.deepEqual(post.items.map(i => [i.id, i.priceCents, i.hasPhoto]), [["lamp", 800, true], ["book", 500, false], ["box", 0, false]]);

  const dup = await h.api("POST", "/api/posts", { token: a.token, body: { topic: "secondhand", operationId: uuid(),
    items: [{ id: "x", name: "a", priceCents: 1 }, { id: "x", name: "b", priceCents: 1 }] } });
  assert.equal(dup.status, 400);

  const asked = await h.api("POST", `/api/posts/${post.id}/comments`, { token: b.token, body: { operationId: uuid(), text: "台灯还在吗？", itemId: "lamp" } });
  assert.equal(asked.data.comments[0].itemName, "台灯");
  const badItem = await h.api("POST", `/api/posts/${post.id}/comments`, { token: b.token, body: { operationId: uuid(), text: "?", itemId: "nope" } });
  assert.equal(badItem.status, 400);

  const reported = await h.api("POST", "/api/reports", { token: b.token, body: { targetType: "post", targetId: post.id, reason: "spam" } });
  assert.equal(reported.status, 200);
  await h.api("POST", "/api/blocks", { token: b.token, body: { userId: a.id } });
  assert.equal((await h.api("GET", "/api/posts?topic=secondhand", { token: b.token })).data.posts.length, 0);
  assert.equal((await h.api("GET", `/api/posts/${post.id}`, { token: b.token })).status, 404);
  await h.api("DELETE", `/api/blocks/${a.id}`, { token: b.token });
  assert.equal((await h.api("GET", "/api/posts?topic=secondhand", { token: b.token })).data.posts.length, 1);

  assert.equal((await h.api("DELETE", `/api/posts/${post.id}`, { token: b.token })).status, 403);
  assert.equal((await h.api("DELETE", `/api/posts/${post.id}`, { token: a.token })).status, 200);
  assert.equal((await h.api("GET", "/api/posts?topic=secondhand", { token: b.token })).data.posts.length, 0);
});

test("admins resolve reports by removing content", async t => {
  const h = harness(t);
  const a = await h.login("alice");
  const admin = await h.login("admin");
  h.env.ADMIN_IDS = admin.id;
  await h.api("PATCH", "/api/me", { token: a.token, body: { acceptTerms: true } });
  const post = (await h.api("POST", "/api/posts", { token: a.token, body: { topic: "meal", day: DAY, operationId: uuid(), text: "spam" } })).data.post;
  await h.api("POST", "/api/reports", { token: admin.token, body: { targetType: "post", targetId: post.id, reason: "spam" } });
  assert.equal((await h.api("GET", "/api/reports", { token: a.token })).status, 403);
  const reports = (await h.api("GET", "/api/reports", { token: admin.token })).data.reports;
  assert.equal(reports.length, 1);
  await h.api("POST", `/api/reports/${reports[0].id}`, { token: admin.token, body: { remove: true } });
  assert.equal((await h.api("GET", `/api/posts/${post.id}`, { token: a.token })).status, 404);
});

test("提醒大厅: messages from students, arrival notices only from admins, replies thread", async t => {
  const h = harness(t);
  const a = await h.login("alice");
  const admin = await h.login("admin");
  h.env.ADMIN_IDS = admin.id;
  const base = `/api/runs/umn-afternoon/reminders?campus=umn&day=${DAY}`;
  const denied = await h.api("POST", base, { token: a.token, body: { kind: "arrival", operationId: uuid(), pickup: "Coffman", text: "到啦" } });
  assert.equal(denied.status, 403);
  const notice = await h.api("POST", base, { token: admin.token, body: { kind: "arrival", operationId: uuid(), pickup: "Coffman 南门", text: "餐已送到" } });
  assert.equal(notice.status, 200, JSON.stringify(notice.data));
  assert.equal(notice.data.viewer.canPostArrival, true);
  const noticeId = notice.data.notices[0].id;
  await h.api("POST", base, { token: a.token, body: { kind: "reply", operationId: uuid(), noticeId, text: "马上来" } });
  const hall = await h.api("POST", base, { token: a.token, body: { kind: "message", operationId: uuid(), text: "我到了" } });
  assert.equal(hall.data.notices[0].replies[0].text, "马上来");
  assert.equal(hall.data.messages[0].isMine, true);
  assert.equal(hall.data.viewer.canPostArrival, false);
});

test("account deletion: blocked while an order is open, then removes personal data", async t => {
  const h = harness(t);
  const a = await h.login("alice");
  await h.api("PATCH", "/api/me", { token: a.token, body: { nickname: "小禾", acceptTerms: true } });
  await h.api("POST", "/api/posts", { token: a.token, body: { topic: "meal", day: DAY, operationId: uuid(), text: "hello", photo: tinyJpeg } });
  await h.prepay(a, DAY);
  const blocked = await h.api("DELETE", "/api/me", { token: a.token });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.error, "active_order");
  const run = (await h.api("GET", `/api/runs/umn-afternoon?day=${DAY}`, { token: a.token })).data;
  await h.api("DELETE", `/api/runs/umn-afternoon?day=${DAY}`, { token: a.token,
    body: { operationId: uuid(), revision: run.paymentRevision, useBalance: false } });
  const deleted = await h.api("DELETE", "/api/me", { token: a.token });
  assert.equal(deleted.status, 200);
  assert.equal((await h.api("GET", "/api/me", { token: a.token })).status, 401);
  assert.equal(h.media.size, 0);
  const b = await h.login("bob");
  assert.equal((await h.api("GET", `/api/posts?topic=meal&day=${DAY}`, { token: b.token })).data.posts.length, 0);
  const fresh = await h.login("alice");
  assert.notEqual(fresh.id, a.id);
});

test("public pages for App Store review exist", async t => {
  const h = harness(t);
  for (const path of ["/privacy", "/terms", "/support", "/run/2026-12-11", "/.well-known/apple-app-site-association"]) {
    const r = await h.api("GET", path);
    assert.equal(r.status, 200, path);
  }
  const config = await h.api("GET", "/api/config");
  assert.equal(config.data.menu.length, 10);
});

test("without an R2 bucket, photos are stored in and served from D1", async t => {
  const h = harness(t, { env: { MEDIA: undefined } });
  const a = await h.login("alice");
  const avatar = await h.api("PUT", "/api/me/avatar", { token: a.token, body: { photo: tinyJpeg } });
  assert.equal(avatar.status, 200, JSON.stringify(avatar.data));
  const served = await h.api("GET", avatar.data.avatarURL);
  assert.equal(served.status, 200);
  await h.api("PUT", "/api/me/avatar", { token: a.token, body: { photo: null } });
  assert.equal((await h.api("GET", avatar.data.avatarURL)).status, 404);
});

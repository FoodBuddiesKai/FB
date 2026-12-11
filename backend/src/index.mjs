// FoodBudies API — Cloudflare Worker entry point.
import { HttpError, db, error, json, readJson } from "./http.mjs";
import { authenticate, signInForDevelopment, signInWithApple, signInWithGoogle, signOut } from "./auth.mjs";
import { getRun, publicRunInfo, settleDue, withdraw } from "./runs.mjs";
import { completeCheckout, createCheckout, processRefunds, stripeWebhook } from "./stripe.mjs";
import { activity, deleteAccount, me, setAvatar, updateMe } from "./profile.mjs";
import { addComment, createPost, deleteComment, deletePost, getPost, listComments, listPosts, setLike } from "./community.mjs";
import { block, listBlocks, listReports, report, resolveReport, unblock } from "./moderation.mjs";
import { getHall, hallPhoto, postHall } from "./reminders.mjs";
import { serveMedia } from "./media.mjs";
import { appleAppSiteAssociation, invitePage, privacyPage, supportPage, termsPage } from "./pages.mjs";
import { RUN } from "./menu.mjs";

const RUN_PATH = "/api/runs/" + RUN;

function allow(method, ...methods) {
  if (!methods.includes(method)) throw new HttpError("method_not_allowed", 405);
}

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // Public pages
  if (path === "/" || path === "/support") return supportPage(env);
  if (path === "/privacy") return privacyPage(env);
  if (path === "/terms") return termsPage(env);
  if (path === "/.well-known/apple-app-site-association") return appleAppSiteAssociation(env);
  if (path.startsWith("/run/")) return invitePage(env, url.searchParams.get("day") || path.slice(5));
  if (path.startsWith("/media/")) return serveMedia(env, path.slice(7));

  if (!path.startsWith("/api/")) return error("not_found", 404);
  const database = db(env);

  // Unauthenticated API
  if (path === "/api/config") return json(publicRunInfo());
  if (path === "/api/auth/apple") { allow(method, "POST"); return signInWithApple(request, env, database, env.fetchImpl || fetch); }
  if (path === "/api/auth/google") { allow(method, "POST"); return signInWithGoogle(request, env, database, env.fetchImpl || fetch); }
  if (path === "/api/auth/dev") { allow(method, "POST"); return signInForDevelopment(request, env, database); }
  if (path === "/api/stripe/webhook") { allow(method, "POST"); return stripeWebhook(request, env, database); }

  const user = await authenticate(request, database);
  if (path === RUN_PATH && method === "GET") return getRun(database, url, user);
  if (!user) return error("sign_in_required", 401);

  if (path === "/api/auth/signout") { allow(method, "POST"); return signOut(request, database); }

  // Runs, orders and payments
  if (path === RUN_PATH) {
    allow(method, "DELETE");
    const response = await withdraw(database, url, user, await readJson(request));
    ctx?.waitUntil?.(processRefunds(env, database));
    return response;
  }
  if (path === RUN_PATH + "/checkout") { allow(method, "POST"); return createCheckout(request, env, database, url, user); }
  let match = /^\/api\/checkouts\/([0-9a-fA-F-]{36})\/complete$/.exec(path);
  if (match) { allow(method, "POST"); return completeCheckout(env, database, match[1], user); }

  // 提醒大厅
  if (path === RUN_PATH + "/reminders") {
    allow(method, "GET", "POST");
    return method === "GET" ? getHall(env, database, url, user) : postHall(request, env, database, url, user);
  }
  if (path === RUN_PATH + "/reminders/photo") { allow(method, "GET"); return hallPhoto(database, url); }

  // Profile
  if (path === "/api/me") {
    allow(method, "GET", "PATCH", "DELETE");
    if (method === "GET") return me(env, database, user);
    if (method === "PATCH") return updateMe(request, env, database, user);
    return deleteAccount(env, database, user);
  }
  if (path === "/api/me/avatar") { allow(method, "PUT"); return setAvatar(request, env, database, user); }
  if (path === "/api/me/activity") { allow(method, "GET"); return activity(env, database, url, user); }

  // Community
  if (path === "/api/posts") {
    allow(method, "GET", "POST");
    return method === "GET" ? listPosts(database, url, user) : createPost(request, env, database, user);
  }
  match = /^\/api\/posts\/([0-9a-fA-F-]{36})(\/comments|\/like)?$/.exec(path);
  if (match) {
    const [, id, sub] = match;
    if (!sub) { allow(method, "GET", "DELETE"); return method === "GET" ? getPost(database, id, user) : deletePost(env, database, id, user); }
    if (sub === "/like") { allow(method, "PUT"); return setLike(request, database, id, user); }
    allow(method, "GET", "POST");
    return method === "GET" ? listComments(database, id, user) : addComment(request, database, id, user);
  }
  match = /^\/api\/comments\/([0-9a-fA-F-]{36})$/.exec(path);
  if (match) { allow(method, "DELETE"); return deleteComment(env, database, match[1], user); }

  // Safety
  if (path === "/api/reports") { allow(method, "GET", "POST"); return method === "POST" ? report(request, database, user) : listReports(env, database, user); }
  match = /^\/api\/reports\/(\d+)$/.exec(path);
  if (match) { allow(method, "POST"); return resolveReport(env, database, user, match[1], await readJson(request)); }
  if (path === "/api/blocks") { allow(method, "GET", "POST"); return method === "POST" ? block(request, database, user) : listBlocks(database, user); }
  match = /^\/api\/blocks\/([0-9a-fA-F-]{36})$/.exec(path);
  if (match) { allow(method, "DELETE"); return unblock(database, user, match[1]); }

  return error("not_found", 404);
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await route(request, env, ctx);
    } catch (err) {
      if (err instanceof HttpError) return error(err.code, err.status, err.extra);
      console.error(err);
      return error("temporarily_unavailable", 503);
    }
  },

  // Every 5 minutes: settle runs that passed their 09:00 cutoff and send card refunds.
  async scheduled(event, env, ctx) {
    const database = db(env);
    await settleDue(database, null);
    await processRefunds(env, database, 100);
  }
};

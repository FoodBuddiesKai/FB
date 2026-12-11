import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, webcrypto } from "node:crypto";
import vm from "node:vm";
import { createRequire } from "node:module";
import { d1Adapter } from "./support/d1-fixture.mjs";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const origin = "https://campus.example.test";
const day = "2026-12-11";
const { httpService } = createRequire(import.meta.url)("../dist/reminder-hall.js");
function hall(t, beforePhotos) {
  const data = new DatabaseSync(":memory:");
  data.exec(read("drizzle/0002_reminder_hall.sql"));
  beforePhotos?.(data);
  data.exec(read("drizzle/0003_reminder_photos.sql"));
  t.after(() => data.close());
  class Clock extends Date { static now() { return Date.parse(day + "T21:30:00Z"); } }
  const ctx = vm.createContext({ Date: Clock, Intl, crypto: webcrypto, URL, Request, Response, TextDecoder, atob, btoa, ASSET_MAP: {}, PoolMenu: [] });
  for (const file of ["dist/schedule.js", "worker/reminders.mjs", "worker/handler.mjs"]) {
    vm.runInContext(read(file).replace("export default {", "this.worker = {"), ctx);
  }
  const env = { DB: d1Adapter(data), REMINDER_ADMIN_IDS: " class-admin , other-admin" };
  return async (user, body, options = {}) => {
    const path = options.pathname || "/api/runs/umn-afternoon/reminders" + (options.photoId === undefined ? "" : "/photo");
    const url = new URL(path, origin);
    url.searchParams.set("campus", options.campus || "umn");
    url.searchParams.set("day", options.day || day);
    if (options.photoId !== undefined) url.searchParams.set("id", options.photoId);
    const headers = { Origin: options.origin || origin, "Content-Type": "application/json" };
    if (user) headers["oai-authenticated-user-id"] = user;
    const result = await ctx.worker.fetch(new Request(url, {
      headers, method: options.method || (body ? "POST" : "GET"), body: body ? JSON.stringify(body) : undefined
    }), env);
    const type = result.headers.get("Content-Type") || "";
    if (type === "image/jpeg") return { status: result.status, headers: result.headers, bytes: Buffer.from(await result.arrayBuffer()) };
    if (type.includes("application/json")) return { status: result.status, ...await result.json() };
    return { status: result.status };
  };
}
const item = (kind, text, extra = {}) => ({ kind, text, operationId: randomUUID(), ...extra });

test("students can speak in an empty hall; arrival is pinned to its run and replies stay with it", async t => {
  const request = hall(t);
  const first = await request("student-account", item("message", "有同学到南门了吗？", { authorName: "管理员", authorRole: "admin" }));
  assert.equal(first.status, 200);
  assert.equal(first.notices.length, 0);
  assert.equal(first.messages[0].authorRole, "student");
  assert.equal(first.messages[0].isMine, true);
  const arrival = await request("class-admin", item("arrival", "餐到啦", { pickup: "Coffman 南门" }));
  assert.equal(arrival.viewer.canPostArrival, true);
  assert.equal(arrival.notices[0].authorRole, "admin");
  const id = arrival.notices[0].id;
  const reply = item("reply", "来啦", { noticeId: id });
  const a = await request("student-account", reply);
  assert.equal(a.notices[0].replies[0].text, "来啦");
  const repeated = await Promise.all([request("student-account", reply), request("student-account", reply)]);
  assert.ok(repeated.every(result => result.notices[0].replies.length === 1));
  assert.equal((await request("student-account", { ...reply, text: "different" })).status, 409);
  assert.equal((await request("student-account", item("reply", "跨日", {noticeId:id}), { day:"2026-12-10" })).status, 404);
  const later = await request("other-admin", item("arrival", "取餐", {pickup:"7 West"}));
  assert.equal(later.notices[0].pickup, "7 West");
  assert.equal(later.notices[1].replies[0].text, "来啦");
  assert.equal((await request("observer")).messages[0].isMine, false);
  assert.equal((await request("observer", null, {day:"2026-12-10"})).notices.length, 0);
});

test("the shared hall derives permissions and author from the server", async t => {
  const request = hall(t);
  const body = item("arrival", "餐到啦", {pickup:"7 West",authorRole:"admin"});
  assert.equal((await request(null)).status, 401);
  assert.equal((await request("student", body)).status, 403);
  assert.equal((await request("class-admin", body, {origin:"https://elsewhere.example"})).status, 403);
  assert.equal((await request("class-admin", body, {campus:"other"})).status, 404);
  assert.equal((await request("class-admin", body, {day:"2026-12-12"})).status, 400);
  assert.equal((await request("class-admin", {...body, pickup:"   "})).status, 400);
  assert.equal((await request("student", item("message", " "))).status, 400);
  assert.equal((await request("student")).notices.length, 0);
  assert.equal((await request("class-admin", body)).status, 200);
  assert.equal((await request("student")).viewer.canPostArrival, false);
});

test("the shipped hall client shares messages, arrivals and replies between accounts through the worker", async t => {
  const gateway = hall(t);
  const scope = { campus: "umn", runId: "umn-afternoon", day };
  const client = user => httpService(async (path, options) => {
    const url = new URL(path, origin);
    assert.equal(url.pathname, "/api/runs/umn-afternoon/reminders");
    const payload = options.body ? JSON.parse(options.body) : null;
    const { status, ...body } = await gateway(user, payload, {
      campus: url.searchParams.get("campus"), day: url.searchParams.get("day")
    });
    return Response.json(body, { status });
  });
  const admin = client("class-admin"), student = client("student"), observer = client("observer");
  const { notices } = await admin.postArrival(scope, { pickup: "7 West", text: "在前台，报名字取餐", operationId: randomUUID() });
  await student.postReply(scope, { noticeId: notices[0].id, text: "看到了", operationId: randomUUID() });
  await student.postMessage(scope, { text: "我已经取到了", operationId: randomUUID() });
  const board = await observer.getSnapshot(scope);
  assert.equal(board.notices[0].replies[0].text, "看到了");
  assert.equal(board.messages[0].text, "我已经取到了");
  assert.equal(board.viewer.canPostArrival, false);
  await assert.rejects(student.postArrival(scope, { pickup: "7 West", text: "到啦", operationId: randomUUID() }),
    err => err.code === "forbidden");
});

// Two tiny JPEGs, each encoding a different solid color.
const redPhoto = { mime: "image/jpeg", data: "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCFAG1of//Z" };
const bluePhoto = { mime: "image/jpeg", data: "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCFAWAl/9k=" };

test("a photo-only message loads through its authenticated hall route; snapshots omit the image bytes", async t => {
  const request = hall(t);
  const post = item("message", undefined, {photo:redPhoto});
  const created = await request("student-a", post);
  assert.equal(created.status, 200);
  const {id,photoURL} = created.messages[0];
  assert.equal(created.messages[0].hasPhoto, true);
  assert.equal(created.messages[0].text, "");
  assert.equal(photoURL, "/api/runs/umn-afternoon/reminders/photo?campus=umn&day="+day+"&id="+id);
  assert.ok(!JSON.stringify(created).includes(redPhoto.data));
  for (const actor of ["student-a","student-b","class-admin"]) {
    const photo = await request(actor, null, {photoId:id});
    assert.equal(photo.status, 200);
    assert.deepEqual(photo.bytes, Buffer.from(redPhoto.data,"base64"));
    assert.equal(photo.headers.get("Cache-Control"),"private, no-store");
    assert.equal(photo.headers.get("X-Content-Type-Options"),"nosniff");
    assert.equal(photo.headers.get("Cross-Origin-Resource-Policy"),"same-origin");
  }
  assert.equal((await request(null, null, {photoId:id})).status, 401);
  for (const scope of [{day:"2026-12-10"},{campus:"elsewhere"},{pathname:"/api/runs/other/reminders/photo"}]) {
    assert.equal((await request("student-b", null, {photoId:id,...scope})).status, 404);
  }
  for (const photoId of [randomUUID(), "invalid", ""]) {
    assert.equal((await request("student-a", null, {photoId})).status,404);
  }
  assert.equal((await request("student-a", null, {photoId:id,method:"POST"})).status,405);
  const text = await request("student-a", item("message","照片在上一条"));
  assert.equal((await request("student-a", null, {photoId:text.messages[1].id})).status,404);
});

test("retries for a picture compare its actual bytes and caption; one successful post survives concurrent requests", async t => {
  const request = hall(t);
  const post = item("message","取餐位置",{photo:redPhoto});
  const attempts = await Promise.all([request("author",post),request("author",post)]);
  assert.ok(attempts.every(result => result.status === 200 && result.messages.length === 1));
  for (const changes of [{photo:bluePhoto},{photo:null},{text:"新说明"}]) {
    assert.equal((await request("author",{...post,...changes})).status,409);
  }
  const text = item("message","纯文字");
  assert.equal((await request("author",text)).status,200);
  assert.equal((await request("author",{...text,photo:redPhoto})).status,409);
  assert.equal((await request("reader")).messages.length,2);
});

test("the worker bounds upload size, actual JPEG markers and decoded dimensions before writing", async t => {
  const request = hall(t);
  const large = Buffer.from(redPhoto.data,"base64");
  const sof = large.indexOf(Buffer.from([255,192]));
  assert.ok(sof > 0);
  large.writeUInt16BE(3000,sof+5);
  const broken = [
    {mime:"image/png",data:redPhoto.data}, {mime:"image/jpeg",data:"iVBORw0KGgo="},
    {mime:"image/jpeg",data:"data:image/jpeg;base64,"+redPhoto.data}, {mime:"image/jpeg",data:"%%%%"},
    {mime:"image/jpeg",data:redPhoto.data.slice(0,-4)}, {mime:"image/jpeg",data:large.toString("base64")},
    {mime:"image/jpeg",data:Buffer.alloc(350*1024+1).toString("base64")}, {mime:"image/jpeg",data:""}
  ];
  for (const photo of broken) {
    assert.equal((await request("author",item("message","",{photo}))).status,400);
  }
  assert.equal((await request("author",item("message","",{photo:{mime:"image/jpeg",data:"a".repeat(500000)}}))).status,413);
  assert.equal((await request("author",item("message","ok",{unused:" ".repeat(8300)}))).status,413);
  assert.equal((await request("author",item("message","",{photo:null}))).status,400);
  assert.equal((await request("class-admin",item("arrival","到餐",{pickup:"南门",photo:redPhoto}))).status,400);
  assert.equal((await request("author",item("reply","看看",{noticeId:randomUUID(),photo:redPhoto}))).status,400);
  assert.equal((await request("reader")).messages.length,0);
});

test("grouping keys distinguish authors and persist across kinds, while remaining local to each dated hall", async t => {
  const request = hall(t);
  const prior = await request("student-secret-one",item("message","昨天"),{day:"2026-12-10"});
  const notice = (await request("class-admin",item("arrival","餐到啦",{pickup:"A"}))).notices[0];
  await request("student-secret-one",item("message","甲1"));
  await request("student-secret-two",item("message","乙"));
  await request("student-secret-one",item("reply","甲回复",{noticeId:notice.id}));
  await request("class-admin",item("message","管理员"));
  const board = await request("student-secret-one",item("message","甲2"));
  const [a,b,admin,again] = board.messages;
  assert.deepEqual([board.notices[0],a,b,board.notices[0].replies[0],admin,again].map(row=>row.sequence),[1,2,3,4,5,6]);
  assert.equal(prior.messages[0].sequence,1);
  assert.ok(a.authorKey && b.authorKey);
  assert.equal(a.authorName,b.authorName);
  assert.notEqual(a.authorKey,b.authorKey);
  assert.equal(a.authorKey,again.authorKey);
  assert.equal(a.authorKey,board.notices[0].replies[0].authorKey);
  assert.equal(admin.authorKey,notice.authorKey);
  assert.notEqual(a.authorKey,prior.messages[0].authorKey);
  assert.ok(!JSON.stringify(board).includes("student-secret"));
  assert.ok(!JSON.stringify(board).includes("class-admin"));
});

test("the photo migration preserves existing text-only rows and their retries", async t => {
  const post = item("message","之前的留言");
  const request = hall(t,db => db.prepare(
    "INSERT INTO hall_entries(id,campus,run_id,service_day,actor_id,actor_role,operation_id,kind,body,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)"
  ).run(randomUUID(),"umn","umn-afternoon",day,"author","student",post.operationId,"message",post.text,0));
  const board = await request("author",post);
  assert.equal(board.status,200);
  assert.equal(board.messages.length,1);
  assert.equal(board.messages[0].text,post.text);
  assert.equal(board.messages[0].photoURL,undefined);
  assert.equal((await request("reader",null,{photoId:board.messages[0].id})).status,404);
});

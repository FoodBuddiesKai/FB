const assert = require("node:assert/strict");
const {webcrypto} = require("node:crypto");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = readFileSync(join(__dirname, "../dist/community-store.js"), "utf8");
const meal = {topic: "meal", runDay: "2026-12-11", text: "今天的盒饭"};
const market = {topic: "secondhand", text: "二手电饭煲"};

function load(root) {
  root.crypto = webcrypto;
  root.PoolCatalog = {products: [{id: "meal"}]};
  vm.runInNewContext(script, {window: root, Blob, CustomEvent});
  return root.FoodBuddiesCommunityStore;
}

test("the community adapter is lazy and preserves an existing integration", () => {
  const nativeStore = {listPosts: async () => []};
  assert.equal(load({FoodBuddiesCommunityStore: nativeStore}), nativeStore);
  let opens = 0;
  const local = load({indexedDB: {open() { opens++; }}});
  assert.equal(opens, 0);
  assert.equal(local.local, true);
  assert.match(local.accept, /video\/mp4/);
});

test("invalid dates, empty posts, prices, comments and attachments never open storage", async () => {
  let opens = 0;
  const store = load({indexedDB: {open() { opens++; }}});
  await assert.rejects(store.listPosts({topic: "meal", runDay: "2026-02-30"}), /拼餐日期/);
  await assert.rejects(store.createPost({...meal, text: " "}), /写点内容/);
  await assert.rejects(store.createPost({...meal, text: "x".repeat(1001)}), /1000/);
  await assert.rejects(store.createPost({...market, priceCents: 0.5}), /价格/);
  await assert.rejects(store.createPost({...market, productId: "meal"}), /本趟菜单/);
  await assert.rejects(store.createPost({...meal, productId: "missing"}), /本趟菜单/);
  await assert.rejects(store.createPost({...meal, media: new Blob(["<svg/>"], {type: "image/svg+xml"})}), /支持的图片/);
  await assert.rejects(store.createPost({...meal, media: new Blob([new Uint8Array(store.limits.imageBytes + 1)], {type: "image/png"})}), /10 MB/);
  await assert.rejects(store.addComment("id", "  "), /写评论/);
  await assert.rejects(store.addComment("id", "x".repeat(301)), /300/);
  assert.equal(opens, 0);
});

test("local storage errors are retryable and never emit a published post", async () => {
  let opens = 0, emitted = 0;
  const store = load({
    dispatchEvent() { emitted++; },
    indexedDB: {open() { opens++; throw new DOMException("denied", "SecurityError"); }}
  });
  await assert.rejects(store.createPost({...meal, productId: "meal"}), /本机存储/);
  await assert.rejects(store.createPost({...market, priceCents: 0}), /本机存储/);
  assert.equal(opens, 2);
  assert.equal(emitted, 0);
});

test("a media post publishes only after its metadata and Blob transaction commits", async () => {
  let writes, tx, ready;
  const events = [];
  const db = {
    transaction(names, mode) {
      tx = {names: Array.from(names), mode,
        objectStore(name) {
          return {add(...args) { writes.push({name, args}); }};
        }};
      queueMicrotask(ready);
      return tx;
    }
  };
  const store = load({
    indexedDB: {open() {
      const request = {result: db};
      queueMicrotask(() => request.onsuccess());
      return request;
    }},
    dispatchEvent(e) { events.push(e.detail); }
  });
  const image = new Blob(["example"], {type: "image/webp"});
  const input = {...meal, productId: "meal", media: image};
  const queued = () => { writes = []; return new Promise(resolve => { ready = resolve; }); };

  let pending = queued();
  const success = store.createPost(input);
  await pending;
  assert.deepEqual(tx.names, ["posts", "media"]);
  assert.equal(tx.mode, "readwrite");
  assert.equal(events.length, 0);
  const post = writes[0].args[0];
  assert.equal(post.scope, "meal:umn-afternoon:2026-12-11");
  assert.equal(post.mediaType, "image/webp");
  assert.equal(post.productId, "meal");
  assert.equal(Object.hasOwn(post, "media"), false);
  const [storedMedia, mediaKey] = writes[1].args;
  assert.equal(mediaKey,post.id);
  assert.equal(storedMedia.format,"bytes-v1");
  assert.equal(storedMedia.type,"image/webp");
  assert.equal(new TextDecoder().decode(storedMedia.bytes),"example");
  tx.oncomplete();
  assert.equal((await success).id, post.id);
  assert.equal(events[0].postId, post.id);

  pending = queued();
  const failure = store.createPost({...market, priceCents: 1500, media: image});
  await pending;
  assert.equal(writes[0].args[0].scope, "campus:secondhand");
  tx.error = new DOMException("quota", "QuotaExceededError");
  tx.onabort();
  await assert.rejects(failure, /空间|存储已满/);
  assert.equal(events.length, 1);
});

// A transactional test double for the three v1 stores. New adapters can revisit
// the same database to exercise persisted metadata, ordering and Blob lookups.
function communityDatabaseFixture() {
  const tables = Object.fromEntries(["posts", "media", "comments"].map(name => [name, new Map()]));
  const fixture = {tables, failKey:null};
  fixture.open = () => {
    const openRequest = {result:{transaction}};
    queueMicrotask(() => openRequest.onsuccess());
    return openRequest;
  };
  function transaction(names, mode) {
    const draft = Object.fromEntries(names.map(name => [name, new Map(tables[name])]));
    let pending = 0, ended = false;
    const tx = {abort() { if (!ended) { ended = true; queueMicrotask(() => tx.onabort()); } }, objectStore};
    function complete() {
      if (ended || pending) return;
      ended = true;
      if (mode === "readwrite") for (const name of names) tables[name] = draft[name];
      tx.oncomplete();
    }
    function request(work) {
      const handle = {};
      pending++;
      queueMicrotask(() => {
        if (ended) return;
        try {
          handle.result = structuredClone(work());
          handle.onsuccess?.();
        } catch (error) { tx.error = error; tx.abort(); }
        pending--;
        queueMicrotask(complete);
      });
      return handle;
    }
    function objectStore(name) {
      const table = draft[name];
      assert.ok(table);
      function write(value, key, insertOnly) {
        return request(() => {
          if (fixture.failKey && String(key).endsWith(fixture.failKey)) throw new DOMException("quota", "QuotaExceededError");
          if (insertOnly && table.has(key)) throw new DOMException("duplicate", "ConstraintError");
          table.set(key, structuredClone(value));
          return key;
        });
      }
      return {
        add:(v,key=v.id) => write(v,key,true), put:(v,key=v.id) => write(v,key,false),
        getAll:() => request(() => [...table.values()]),
        get:key => request(() => table.get(key)),
        index(index) {
          const field = {byScope:"scope",byPost:"postId"}[index];
          assert.ok(field);
          return {getAll:key => request(() => [...table.values()].filter(row => row[field] === key))};
        }
      };
    }
    queueMicrotask(complete);
    return tx;
  }
  return fixture;
}

const item = (id,name,priceCents,photo=null) => ({id,name,priceCents,photo});
const itemInput = items => ({topic:"secondhand",items});
const png = value => new Blob([value], {type:"image/png"});

test("one listing preserves ordered items, exact cents and independent photos across reopening", async () => {
  const db = communityDatabaseFixture(), events=[];
  const fresh = () => load({indexedDB:db, dispatchEvent:event => events.push(event.detail)});
  const store = fresh();
  // A draft can remove its middle row and reorder other rows before publication.
  const rows = [item("lamp","台灯",800,png("lamp photo")),item("removed","椅子",2500,png("removed photo")),
    item("book","  课本  ",25,png("book photo")),item("box","收纳盒",0)];
  rows.splice(1,1);
  const saved = await store.createPost(itemInput([rows[1],rows[0],rows[2]]));
  assert.equal(events.length,1);
  assert.equal(db.tables.posts.size,1);
  assert.equal(db.tables.media.size,2);
  assert.equal(saved.scope,"campus:secondhand");
  assert.equal(saved.author,"我");
  assert.equal(Array.from(saved.items).some(i => Object.hasOwn(i,"photo")),false);
  const next = fresh();
  const [post] = await next.listPosts({topic:"secondhand"});
  assert.deepEqual(Array.from(post.items,i=>[i.id,i.name,i.priceCents,i.hasPhoto]),
    [["book","课本",25,true],["lamp","台灯",800,true],["box","收纳盒",0,false]]);
  assert.equal(await (await next.readItemPhoto(saved.id,"lamp")).text(),"lamp photo");
  assert.equal(await (await next.readItemPhoto(saved.id,"book")).text(),"book photo");
  assert.equal(await next.readItemPhoto(saved.id,"removed"),null);
  assert.equal(await next.readItemPhoto(saved.id,"box"),null);
  const other = await next.createPost(itemInput([item("book","另一帖",100,png("separate"))]));
  assert.equal(await (await next.readItemPhoto(other.id,"book")).text(),"separate");
  assert.equal(await (await next.readItemPhoto(saved.id,"book")).text(),"book photo");

  await next.addComment(saved.id,"可以在哪里取？");
  await next.addComment(saved.id,"台灯还在吗？","lamp");
  await assert.rejects(next.addComment(saved.id,"椅子？","removed"), /没有这件商品/);
  const comments = await fresh().listComments(saved.id);
  assert.equal(comments.length,2);
  const lampComment=comments.find(c=>c.itemId === "lamp");
  assert.equal(lampComment.itemName,"台灯");
  assert.equal(comments.find(c=>c.text === "可以在哪里取？").itemId,undefined);
  assert.equal((await next.listPosts({topic:"secondhand"})).find(p=>p.id===saved.id).commentCount,2);
});

test("multi-item payloads reject invalid or ambiguous rows before opening the database", async () => {
  let opens=0;
  const store=load({indexedDB:{open(){ opens++; }}});
  const bad=[
    [[],/至少/], [[item("a","","a")],/名称/], [[item("a","a".repeat(101),1)],/100/],
    [[item("a","物品",null)],/价格/], [[item("a","物品",1.1)],/价格/], [[item("a","物品",-1)],/价格/],
    [[item("a","物品",100000000)],/价格/], [[item("a:b","物品",0)],/编号/],
    [[item("a","一",1),item("a","二",2)],/编号/],
    [[item("a","物品",0,new Blob(["video"],{type:"video/mp4"}))],/图片/],
    [[item("a","物品",0,new Blob(["<svg/>"],{type:"image/svg+xml"}))],/图片/],
    [[item("a","物品",0,new Blob([], {type:"image/png"}))],/图片/],
    [[item("a","物品",0,png(new Uint8Array(store.limits.imageBytes+1)))],/10 MB/]
  ];
  for (const [rows,reason] of bad) await assert.rejects(store.createPost(itemInput(rows)),reason);
  await assert.rejects(store.createPost({...meal,items:[item("abc","礼物",0)]}),/闲置/);
  await assert.rejects(store.createPost({...itemInput([item("abc","礼物",0)]),media:png("orphan")}),/每件闲置/);
  assert.equal(opens,0);
});

test("a failed second photo aborts the entire publication and the same draft can be retried", async () => {
  const db=communityDatabaseFixture(), events=[];
  const store=load({indexedDB:db,dispatchEvent:e=>events.push(e.detail)});
  db.failKey=":b";
  const draft=itemInput([item("a","盆栽",0,png("a")),item("b","书",500,png("b"))]);
  await assert.rejects(store.createPost(draft),/存储已满/);
  assert.equal(db.tables.posts.size,0);
  assert.equal(db.tables.media.size,0);
  assert.equal(events.length,0);
  db.failKey=null;
  await store.createPost(draft);
  assert.equal(db.tables.posts.size,1);
  assert.equal(db.tables.media.size,2);
  assert.equal(events.length,1);
});

test("legacy single-item photos and general threads remain readable, and meal video is still supported", async () => {
  const db=communityDatabaseFixture();
  const fresh=()=>load({indexedDB:db,dispatchEvent(){}});
  const first=fresh();
  const legacy=await first.createPost({...market,priceCents:0,media:png("old photo")});
  // A listing created before byte-packing was added has a raw Blob under its
  // original post ID. New readers accept both representations without migration.
  db.tables.media.set(legacy.id,png("old photo"));
  await first.addComment(legacy.id,"还在吗？");
  const video=await first.createPost({...meal,media:new Blob(["movie"],{type:"video/mp4"})});
  const second=fresh();
  const [old]=await second.listPosts({topic:"secondhand"});
  assert.equal(old.items,undefined);
  assert.equal(old.priceCents,0);
  assert.equal((await second.listComments(legacy.id))[0].text,"还在吗？");
  assert.equal(await (await second.readMedia(old.id)).text(),"old photo");
  assert.equal(await (await second.readMedia(video.id)).text(),"movie");
  assert.equal(await second.readItemPhoto(legacy.id,"not-present"),null);
  const many=await second.createPost(itemInput(Array.from({length:55},(_,i)=>item("row-"+i,"搬家物品 "+i,i))));
  assert.equal(many.items.length,55);
});

test("the three-item moving sample is added once, with a bundled lamp photo, preserving existing listings", async () => {
  const db=communityDatabaseFixture(), fetched=[];
  const scope={topic:"secondhand",scope:"campus:secondhand",createdAt:1,commentCount:0};
  db.tables.posts.set("sample:old",{...scope,id:"sample:old",sample:true,text:"旧的自带样例",priceCents:800});
  db.tables.posts.set("personal",{...scope,id:"personal",author:"我",text:"自己的旧单件帖",priceCents:700});
  const loadDemo=()=>load({indexedDB:db,FoodBuddiesLocalPrototype:true,dispatchEvent(){},
    async fetch(path) {
      fetched.push(path);
      const bytes=readFileSync(join(__dirname,"../dist",path));
      return new Response(bytes,{headers:{"Content-Type":"image/webp"}});
    }});
  const demo=loadDemo();
  const rows=await demo.listPosts(scope);
  const sample=rows.find(row=>row.items);
  assert.deepEqual(Array.from(sample.items,i=>[i.name,i.priceCents,i.hasPhoto]),[["台灯",800,true],["课本",500,false],["收纳盒",0,false]]);
  assert.equal(fetched.length,0);
  assert.equal((await (await demo.readItemPhoto(sample.id,"lamp")).arrayBuffer()).byteLength>1000,true);
  assert.deepEqual(fetched,["assets/market-lamp.webp"]);
  assert.equal(await demo.readItemPhoto(sample.id,"book"),null);
  assert.equal(await demo.readItemPhoto("personal","lamp"),null);
  assert.equal((await loadDemo().listPosts(scope)).length,3);
  assert.equal(db.tables.posts.get("personal").priceCents,700);
  const shared=load({indexedDB:db,FoodBuddiesLocalPrototype:false,dispatchEvent(){}});
  assert.deepEqual(Array.from(await shared.listPosts(scope),p=>p.id),["personal"]);
  assert.equal(await shared.readItemPhoto(sample.id,"lamp"),null);
  assert.equal(await shared.getPost(sample.id),null);
  const count = db.tables.posts.get(sample.id).commentCount;
  for (const id of [sample.id, "already-deleted"]) {
    await assert.rejects(shared.listComments(id), /无法查看/);
    await assert.rejects(shared.addComment(id, "还在吗？"), /无法查看/);
  }
  assert.equal(db.tables.posts.get(sample.id).commentCount,count);
});

test("activity is private per account, across both community topics and historical meal days", async () => {
  const db=communityDatabaseFixture(), events=[];
  let profile={accountId:"local-demo",nickname:"阿米",avatar:"test-avatar"};
  const fresh=()=>load({indexedDB:db, dispatchEvent:e=>events.push(e.detail), BaoProfile:{identity:()=>profile},FoodBuddiesLocalPrototype:true});
  const store=fresh();
  const own=await store.createPost({...meal,runDay:"2026-11-01"});
  const marketPost=await store.createPost(itemInput([item("lamp","台灯",800)]));
  await store.addComment(own.id,"谁也在这里？");
  const sample=(await store.listPosts({topic:"secondhand"})).find(s=>s.sample);
  assert.equal((await store.listActivity("likes")).length,0);
  assert.equal((await store.listActivity("posts")).length,2);
  assert.equal(own.author,"阿米");
  assert.equal(own.authorId,"local-demo");
  const once=await store.setLike(sample.id,true);
  assert.equal(once.likeCount,1);
  assert.equal(once.liked,true);
  assert.equal(once.owned,false);
  await store.setLike(sample.id,true);
  assert.equal(events.filter(e=>e.kind==="like").length,1);
  assert.equal((await fresh().listActivity("likes"))[0].id,sample.id);
  profile={accountId:"second-account",nickname:"云",avatar:"pic"};
  assert.equal((await store.getPost(sample.id)).liked,false);
  assert.equal((await store.listActivity("posts")).length,0);
  assert.equal((await store.listActivity("likes")).length,0);
  const peer=await store.setLike(sample.id,true);
  assert.equal(peer.likeCount,2);
  const peerPost=await store.createPost(market);
  await store.addComment(own.id,"我也在。");
  await store.setLike(own.id,true);
  profile={accountId:"local-demo",nickname:"小米",avatar:"new-photo"};
  const mine=await fresh().getPost(own.id), list=await store.listActivity("posts");
  assert.equal(mine.author,"小米");
  assert.equal(mine.authorAvatar,"new-photo");
  assert.equal(mine.owned,true);
  assert.equal(mine.liked,false);
  assert.equal(mine.likeMembers,undefined);
  assert.equal(list.some(p=>p.id===marketPost.id),true);
  assert.equal(list.some(p=>p.id===peerPost.id),false);
  const comments=await store.listComments(own.id);
  assert.equal(comments.find(c=>c.owned).author,"小米");
  assert.equal(comments.find(c=>!c.owned).author,"云");
  assert.equal((await store.setLike(sample.id,false)).likeCount,1);
  assert.equal((await fresh().listActivity("likes")).length,0);
  await assert.rejects(store.setLike("gone",true),/无法查看/);
  assert.equal(await store.getPost("gone"),null);
  await assert.rejects(store.listActivity("random"),/帖子/);
});

test("unscoped legacy own records belong only to the original demo identity", async () => {
  const db=communityDatabaseFixture();
  db.tables.posts.set("old",{id:"old",author:"我",topic:"secondhand",scope:"campus:secondhand",text:"台灯",createdAt:1,commentCount:1});
  db.tables.comments.set("old-comment",{id:"old-comment",postId:"old",author:"我",text:"可以取",createdAt:2});
  let accountId="signed-in";
  const store=load({indexedDB:db,dispatchEvent(){},BaoProfile:{identity:()=>({accountId,nickname:"小北"})}});
  assert.equal((await store.listActivity("posts")).length,0);
  assert.equal((await store.listComments("old"))[0].owned,false);
  accountId="local-demo";
  assert.equal((await store.listActivity("posts"))[0].author,"小北");
  assert.equal((await store.listComments("old"))[0].author,"小北");
  assert.equal((await store.setLike("old",true)).liked,true);
});

test("public nickname and avatar follow an author's current profile without copying photos into posts", async () => {
  const db=communityDatabaseFixture();
  let me="writer", publicWriter={nickname:"小禾",avatar:"original-photo"};
  const store=load({indexedDB:db,dispatchEvent(){},BaoProfile:{
    identity:()=>({accountId:me,...(me==="writer"?publicWriter:{nickname:"读者",avatar:""})}),
    publicAuthor:id=>id==="writer"?publicWriter:null
  }});
  const post=await store.createPost(meal);
  await store.addComment(post.id,"评论");
  assert.equal(db.tables.posts.get(post.id).authorAvatar,undefined);
  me="reader";publicWriter={nickname:"新昵称",avatar:"updated-photo"};
  const reopened=await store.getPost(post.id);
  assert.equal(reopened.author,"新昵称");
  assert.equal(reopened.authorAvatar,"updated-photo");
  assert.equal((await store.listComments(post.id))[0].authorAvatar,"updated-photo");
  assert.equal((await store.listActivity("posts")).length,0);
});

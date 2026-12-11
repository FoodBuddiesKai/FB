/* A native community adapter can be installed before this script. The default
   is a local demonstration. Reads return post metadata and load media on demand. */
(function (root) {
  "use strict";
  if (root.FoodBuddiesCommunityStore) return;

  const limits = Object.freeze({postChars: 1000, commentChars: 300, itemNameChars: 100, imageBytes: 10 * 1024 ** 2, videoBytes: 40 * 1024 ** 2});
  const images = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];
  const videos = ["video/mp4", "video/webm", "video/quicktime"];
  const databaseName = "foodbudies-community-demo-v1";
  const sampleMoveId = "sample:campus:secondhand:move";
  const sampleLampImage = "assets/market-lamp.webp";
  const changeEvent = "foodbuddies:community-change";
  let connection, channel;

  // The unscoped v1 “我” was always the original local demo participant.
  // A different signed-in identity never inherits that participant’s activity.
  const legacyOwner = "local-demo";
  function identity() {
    const profile = root.BaoProfile?.identity?.();
    return {id:profile?.accountId || legacyOwner, name:profile?.nickname || "我", avatar:profile?.avatar || ""};
  }
  function owner(record) {
    return record.authorId || (!record.sample && record.author === "我" ? legacyOwner : null);
  }
  function authorFields(record, who) {
    const authorId = owner(record), owned = authorId !== null && authorId === who.id;
    if (owned) return {authorId, owned, author:who.name, authorAvatar:who.avatar};
    if (authorId && root.BaoProfile?.publicAuthor) {
      const publicAuthor = root.BaoProfile.publicAuthor(authorId);
      return {authorId, owned, author:publicAuthor?.nickname || "同学", authorAvatar:publicAuthor?.avatar || ""};
    }
    return {authorId, owned, author:authorId && record.author === "我" ? "同学" : record.author, authorAvatar:record.authorAvatar || ""};
  }
  function publicPost(record, who) {
    const {likeMembers = [], ...post} = record;
    return {...post, ...authorFields(record, who), liked:likeMembers.some(like => like.id === who.id), likeCount:likeMembers.length};
  }
  function available(record) {
    return !!record && (!record.sample || root.FoodBuddiesLocalPrototype === true);
  }

  function emit(detail) {
    root.dispatchEvent(new CustomEvent(changeEvent, {detail}));
  }

  function announce(post, kind) {
    const detail = {topic: post.topic, runDay: post.runDay, postId: post.id};
    if (kind) detail.kind = kind;
    emit(detail);
    try { channel?.postMessage(detail); } catch { /* Readers refresh when reopened. */ }
  }

  function storageError(error) {
    if (error?.name === "QuotaExceededError") return new Error("本机存储已满，请换个小文件再试。");
    return new Error("社区暂时无法访问本机存储，请稍后再试。");
  }

  function openDatabase() {
    if (connection) return connection;
    connection = new Promise((resolve, reject) => {
      let request;
      try { request = root.indexedDB.open(databaseName, 1); }
      catch (error) { reject(storageError(error)); return; }
      let blocked = false;
      request.onupgradeneeded = () => {
        const db = request.result;
        const posts = db.createObjectStore("posts", {keyPath: "id"});
        posts.createIndex("byScope", "scope");
        const comments = db.createObjectStore("comments", {keyPath: "id"});
        comments.createIndex("byPost", "postId");
        db.createObjectStore("media");
      };
      request.onerror = () => reject(storageError(request.error));
      request.onblocked = () => {
        blocked = true;
        reject(new Error("请关闭其他饭搭子页面，再打开社区。"));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); connection = null; };
        db.onclose = () => { connection = null; };
        if (!channel && root.BroadcastChannel) {
          try {
            channel = new root.BroadcastChannel(databaseName);
            channel.onmessage = event => emit(event.data);
          } catch { /* The store also works without cross-tab notifications. */ }
        }
        resolve(db);
      };
    }).catch(error => { connection = null; throw error; });
    return connection;
  }

  // All promises resolve only after commit, including Blob and comment-count writes.
  async function transact(names, mode, start) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction(names, mode); }
      catch (error) { reject(storageError(error)); return; }
      let value, reason, requestError;
      tx.oncomplete = () => resolve(value);
      tx.onerror = event => { requestError = event.target.error; };
      tx.onabort = () => reject(reason || storageError(requestError || tx.error));
      function cancel(error) { reason = error; tx.abort(); }
      try { start(tx, result => { value = result; }, cancel); }
      catch (error) { cancel(storageError(error)); }
    });
  }

  function context({topic, runDay, runId = "umn-afternoon"} = {}) {
    if (topic === "secondhand") return {topic, runId: null, runDay: null, scope: "campus:secondhand"};
    if (topic !== "meal" || typeof runId !== "string" || !/^[a-z0-9-]{1,48}$/.test(runId) ||
        typeof runDay !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(runDay)) throw new Error("请选择有效的拼餐班次。");
    const parsed = new Date(runDay + "T00:00:00Z");
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== runDay) throw new Error("请选择有效的拼餐日期。");
    return {topic, runId, runDay, scope: "meal:" + runId + ":" + runDay};
  }

  function cleanText(value, limit) {
    if (value == null) return "";
    if (typeof value !== "string" || value.trim().length > limit) throw new Error("文字最多 " + limit + " 个字符。");
    return value.trim();
  }

  function checkMedia(media) {
    if (media == null) return null;
    if (!(media instanceof Blob) || !media.size || ![...images, ...videos].includes(media.type))
      throw new Error("请选择支持的图片或视频文件。");
    const video = videos.includes(media.type);
    if (media.size > (video ? limits.videoBytes : limits.imageBytes))
      throw new Error(video ? "视频请小于或等于 40 MB。" : "图片请小于或等于 10 MB。");
    return media.type;
  }

  const validItemId = id => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id);
  const itemPhotoKey = (postId, itemId) => "market-photo:" + postId + ":" + itemId;

  function validatePrice(price) {
    if (!Number.isSafeInteger(price) || price < 0 || price > 99999999)
      throw new Error("请输入有效的闲置价格，最多两位小数。");
  }

  function prepareItems(input) {
    if (!Array.isArray(input) || input.length === 0) throw new Error("请至少添加一件闲置。");
    const ids = new Set(), items = [], photos = [];
    for (const row of input) {
      if (!validItemId(row?.id) || ids.has(row.id)) throw new Error("每件闲置都需要唯一的商品编号。");
      ids.add(row.id);
      if (typeof row.name !== "string" || !row.name.trim() || row.name.trim().length > limits.itemNameChars)
        throw new Error("请填写商品名称，最多 " + limits.itemNameChars + " 个字符。");
      validatePrice(row.priceCents);
      let photoType = null;
      if (row.photo != null) {
        if (!(row.photo instanceof Blob) || !images.includes(row.photo.type))
          throw new Error("每件闲置可以选择一张支持的图片。");
        photoType = checkMedia(row.photo);
        photos.push({id: row.id, blob: row.photo});
      }
      items.push({id: row.id, name: row.name.trim(), priceCents: row.priceCents, hasPhoto: !!photoType, photoType});
    }
    return {items, photos};
  }

  // Seed each demo scope under its store's write lock. Deterministic keys
  // make sample discussions safe to open simultaneously in multiple tabs.
  async function listPosts(options) {
    const place=context(options), who=identity();
    const seed=root.FoodBuddiesLocalPrototype===true;
    return transact(seed?["posts","comments"]:["posts"],seed?"readwrite":"readonly",(tx,done)=>{
      const posts=tx.objectStore("posts");
      const req=posts.index("byScope").getAll(place.scope);
      req.onsuccess=()=>{
        const rows=req.result;
        const sampleTime = Date.parse("2020-01-01T12:00:00Z");
        const metadata = {...place, sample:true, commentCount:0, productId:null, priceCents:null, mediaType:null};
        if (seed && place.topic === "meal" && !rows.some(row => row.sample)) {
          const row = {...metadata, id:"sample:"+place.scope+":0", createdAt:sampleTime,
            author:"小禾", text:"今天拼这盒，谁也在 Coffman 取？", productId:"meal", sampleDishImage:true, commentCount:1};
          posts.put(row);
          tx.objectStore("comments").put({id:row.id+":first", author:"小林", text:"我也在南门。",
            postId:row.id, createdAt:sampleTime+1});
          rows.push(row);
        }
        if (seed && place.topic === "secondhand" && !rows.some(row => row.id === sampleMoveId)) {
          const row = {...metadata, id:sampleMoveId, createdAt:sampleTime+1, author:"小林", text:"",
            items:[
              {id:"lamp", name:"台灯", priceCents:800, hasPhoto:true, photoType:"image/webp"},
              {id:"book", name:"课本", priceCents:500, hasPhoto:false, photoType:null},
              {id:"box", name:"收纳盒", priceCents:0, hasPhoto:false, photoType:null}
            ]};
          posts.put(row);
          rows.push(row);
        }
        const visible = seed ? rows : rows.filter(row => !row.sample);
        done(visible.sort((a,b)=>b.createdAt-a.createdAt || a.id.localeCompare(b.id)).map(row => publicPost(row,who)));
      };
    });
  }

  async function getPost(id) {
    if (typeof id !== "string") return null;
    const who = identity();
    return transact(["posts"], "readonly", (tx, done) => {
      const request = tx.objectStore("posts").get(id);
      request.onsuccess = () => done(available(request.result) ? publicPost(request.result, who) : null);
    });
  }

  async function listActivity(kind) {
    if (kind !== "posts" && kind !== "likes") throw new Error("请选择帖子或点赞记录。");
    const who = identity();
    return transact(["posts"], "readonly", (tx, done) => {
      const request = tx.objectStore("posts").getAll();
      request.onsuccess = () => {
        const rows = [];
        for (const record of request.result) {
          if (!available(record)) continue;
          const like = record.likeMembers?.find(entry => entry.id === who.id);
          if (kind === "posts" ? owner(record) === who.id : !!like) {
            rows.push({post:publicPost(record, who), time:kind === "posts" ? record.createdAt : like.at});
          }
        }
        rows.sort((a,b) => b.time - a.time || a.post.id.localeCompare(b.post.id));
        done(rows.map(row => row.post));
      };
    });
  }

  async function setLike(id, liked) {
    if (typeof id !== "string" || typeof liked !== "boolean") throw new Error("无法更新点赞。");
    const who = identity();
    let changed = false;
    const result = await transact(["posts"], "readwrite", (tx, done, cancel) => {
      const posts = tx.objectStore("posts"), request = posts.get(id);
      request.onsuccess = () => {
        const record = request.result;
        if (!available(record)) { cancel(new Error("这条帖子已无法查看。")); return; }
        const previous = record.likeMembers || [];
        if (previous.some(like => like.id === who.id) !== liked) {
          record.likeMembers = liked ? [...previous, {id:who.id, at:Date.now()}] : previous.filter(like => like.id !== who.id);
          posts.put(record);
          changed = true;
        }
        done(publicPost(record, who));
      };
    });
    if (changed) announce(result, "like");
    return result;
  }

  async function createPost(input) {
    const place = context(input);
    const text = cleanText(input.text, limits.postChars);
    const itemPost = input.items !== undefined;
    if (itemPost && (place.topic !== "secondhand" || input.media != null || input.priceCents != null))
      throw new Error("请在每件闲置中填写价格并选择照片。");
    const {items, photos} = itemPost ? prepareItems(input.items) : {items: null, photos: []};
    const mediaType = checkMedia(input.media);
    if (!items && !text && !mediaType) throw new Error("写点内容，或选一张图片、一段视频。");
    const priceCents = input.priceCents ?? null;
    if (priceCents !== null) {
      if (place.topic !== "secondhand") throw new Error("仅闲置帖子可以设置价格。");
      validatePrice(priceCents);
    }
    const productId = input.productId ?? null;
    if (productId !== null && (place.topic !== "meal" || !root.PoolCatalog?.products.some(item => item.id === productId)))
      throw new Error("请选择本趟菜单里的餐品。");
    const who = identity();
    const post = {...place, id: root.crypto.randomUUID(), authorId: who.id, author: who.name, text, priceCents, productId, mediaType,
      createdAt: Date.now(), commentCount: 0};
    if (items) post.items = items;
    // Some WebKit private stores reject structured-cloned Files/Blobs. Read
    // bytes before opening the IndexedDB transaction so it never goes inactive
    // while waiting for a file. The UI still receives ordinary Blobs on read.
    const attachments = [];
    if (mediaType) attachments.push({key:post.id, blob:input.media});
    for (const photo of photos) attachments.push({key:itemPhotoKey(post.id,photo.id), blob:photo.blob});
    const encoded = [];
    for (const attachment of attachments) {
      try {
        encoded.push({key:attachment.key, value:{format:"bytes-v1", type:attachment.blob.type,
          bytes:await attachment.blob.arrayBuffer()}});
      } catch { throw new Error("无法读取选中的文件，请重新选择后再发布。"); }
    }
    // Existing flat listings keep their post-ID media key. Each new item's key
    // follows its stable draft ID, independent of row ordering or deletions.
    await transact(encoded.length ? ["posts", "media"] : ["posts"], "readwrite", tx => {
      tx.objectStore("posts").add(post);
      for (const file of encoded) tx.objectStore("media").add(file.value, file.key);
    });
    announce(post);
    return publicPost(post, who);
  }

  async function readMedia(postId) {
    return transact(["media"], "readonly", (tx, done) => {
      const req = tx.objectStore("media").get(postId);
      req.onsuccess = () => {
        const value = req.result;
        done(value?.format === "bytes-v1" ? new Blob([value.bytes], {type:value.type}) : value || null);
      };
    });
  }

  async function readItemPhoto(postId, itemId) {
    if (typeof postId !== "string" || !validItemId(itemId)) return null;
    if (postId === sampleMoveId && itemId === "lamp" && root.FoodBuddiesLocalPrototype === true) {
      const response = await root.fetch(sampleLampImage);
      if (!response.ok) throw new Error("示例照片暂时无法读取。");
      return response.blob();
    }
    return readMedia(itemPhotoKey(postId, itemId));
  }

  async function listComments(postId) {
    const who = identity();
    return transact(["posts", "comments"], "readonly", (tx, done, cancel) => {
      const parent = tx.objectStore("posts").get(postId);
      parent.onsuccess = () => {
        if (!available(parent.result)) { cancel(new Error("这条帖子已无法查看。")); return; }
        const req = tx.objectStore("comments").index("byPost").getAll(postId);
        req.onsuccess = () => done(req.result.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
          .map(row => ({...row, ...authorFields(row,who)})));
      };
    });
  }

  async function addComment(postId, rawText, itemId = null) {
    const text = cleanText(rawText, limits.commentChars);
    if (!text) throw new Error("请先写评论。");
    if (itemId !== null && !validItemId(itemId)) throw new Error("请选择这条帖子里的商品。");
    const who = identity();
    const comment = {id: root.crypto.randomUUID(), authorId: who.id, author: who.name, postId, text, createdAt: Date.now()};
    const post = await transact(["posts", "comments"], "readwrite", (tx, done, cancel) => {
      const posts = tx.objectStore("posts");
      const req = posts.get(postId);
      req.onsuccess = () => {
        const post = req.result;
        if (!available(post)) { cancel(new Error("这条帖子已无法查看。")); return; }
        if (itemId !== null) {
          const item = post.items?.find(row => row.id === itemId);
          if (!item) { cancel(new Error("这条帖子里没有这件商品。")); return; }
          comment.itemId = item.id;
          comment.itemName = item.name;
        }
        tx.objectStore("comments").add(comment);
        posts.put({...post, commentCount: post.commentCount + 1});
        done(post);
      };
    });
    announce(post);
    return {...comment, ...authorFields(comment,who)};
  }

  root.FoodBuddiesCommunityStore = Object.freeze({
    local: true, label: "本机试用", limits, accept: [...images, ...videos].join(","), imageAccept: images.join(","),
    listPosts, createPost, listComments, addComment, readMedia, readItemPhoto, getPost, setLike, listActivity
  });
})(window);

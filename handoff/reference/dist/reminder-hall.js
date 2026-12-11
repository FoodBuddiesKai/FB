(function (root) {
  "use strict";

  const prefix = "foodbudies.reminders.v1.";
  const sizes = {pickup:80, arrival:240, message:300};
  const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function fail(code) { return Object.assign(new Error(code), {code}); }
  function scopeKey(scope) {
    if (!scope || typeof scope.campus !== "string" || typeof scope.runId !== "string" ||
      !/^[a-z0-9-]{1,48}$/.test(scope.campus) || !/^[a-z0-9-]{1,48}$/.test(scope.runId) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(scope.day)) throw fail("invalid_reminder");
    const date = new Date(scope.day+"T00:00:00Z");
    if (!Number.isFinite(+date) || date.toISOString().slice(0,10) !== scope.day) throw fail("invalid_reminder");
    return [scope.campus, scope.runId, scope.day].join("/");
  }
  function required(value, max) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw fail("invalid_reminder");
    return value.trim();
  }
  const ascending = (a,b) => a.createdAt-b.createdAt || (a.sequence||0)-(b.sequence||0) || a.id.localeCompare(b.id);
  function memoryStorage() {
    const values = new Map();
    return {get length(){return values.size;}, key:i=>Array.from(values.keys())[i]??null,
      getItem:k=>values.get(k)??null, setItem:(k,v)=>values.set(k,v), removeItem:k=>values.delete(k)};
  }

  const photoLimit=350*1024, gap=5*60*1000;
  function photoData(photo) {
    if(!photo || photo.mime!=="image/jpeg" || typeof photo.data!=="string" ||
       photo.data.length>4*Math.ceil(photoLimit/3) || photo.data.length%4!==0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo.data)) throw fail("invalid_photo");
    let raw;
    try{raw=atob(photo.data);}catch{throw fail("invalid_photo");}
    if(raw.length<4 || raw.length>photoLimit || raw.charCodeAt(0)!==255 || raw.charCodeAt(1)!==216 ||
      raw.charCodeAt(raw.length-2)!==255 || raw.charCodeAt(raw.length-1)!==217) throw fail("invalid_photo");
    return photo.data;
  }
  const photoKey=(s,id)=>"foodbudies.chat-photo.v1."+scopeKey(s)+"."+id;
  function timeline(data, demo=false) {
    const rows=[];
    for(const n of data.notices || []){
      rows.push({...n,kind:"arrival",rank:0});
      for(const r of n.replies || [])rows.push({...r,kind:"reply",parent:n,rank:2});
    }
    for(const m of data.messages || [])rows.push({...m,kind:"message",rank:1});
    rows.sort((a,b)=>a.createdAt-b.createdAt || (a.sequence||0)-(b.sequence||0) ||
      a.rank-b.rank || String(a.id).localeCompare(String(b.id)));
    let last=null;
    for(const row of rows){
      row.own=row.isMine===true || (demo && row.isMine==null && row.authorName==="我");
      const key=row.own?"mine":row.authorKey?"other/"+row.authorKey:null;
      row.showTime=!last || row.createdAt-last.createdAt>=gap;
      row.showSender=row.showTime || !key || key!==last?.key || row.authorRole!==last?.authorRole;
      last={createdAt:row.createdAt,key,authorRole:row.authorRole};
    }
    return rows;
  }
  // Each action has one unique key. Unrelated posts and replies can be appended
  // by different tabs without racing on a shared read-modify-write document.
  function localService(storage, now = Date.now, currentProfile = () => null) {
    function events(scope) {
      const start = prefix + scopeKey(scope) + ".";
      const records = [];
      for (let i=0; i<storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(start)) continue;
        const record = JSON.parse(storage.getItem(key));
        if (record && record.id === key.slice(start.length)) records.push(record);
      }
      return records.sort(ascending);
    }
    function localAuthor(record) {
      if(record.profileAccount)return record.profileAccount;
      // Older local prototypes only stored the reserved local-me key or the default 我 marker.
      const unnamedLegacy=!record.authorKey && record.authorRole!=="admin" &&
        (record.isMine===true || (record.isMine==null && record.authorName==="我"));
      return record.authorKey==="local-me" || unnamedLegacy ? "local-demo" : null;
    }
    async function getSnapshot(scope) {
      const account=currentProfile()?.accountId;
      const entries=events(scope).map(record=>{
        const author=localAuthor(record);
        if(!account || !author)return record;
        const own=author===account;
        const legacyName=!own && !record.profileAccount && record.authorName==="我";
        return {...record,profileAccount:author,isMine:own,authorName:legacyName?"同学":record.authorName};
      });
      const notices = new Map();
      const messages = [];
      for (const e of entries) {
        if (e.kind === "arrival") notices.set(e.id, {...e,replies:[]});
        else if (e.kind === "message") messages.push(e);
      }
      for (const e of entries) if (e.kind === "reply") notices.get(e.noticeId)?.replies.push(e);
      return {viewer:{canPostArrival:true,canReply:true}, notices:Array.from(notices.values()).reverse(), messages};
    }
    async function write(scope, input, kind) {
      if (!idPattern.test(input?.operationId)) throw fail("invalid_reminder");
      const actor=currentProfile();
      const key = prefix + scopeKey(scope) + "." + input.operationId;
      const photo=kind==="message" && input.photo!=null ? photoData(input.photo) : null;
      const text=photo && (input.text==null || input.text.trim?.()==="") ? "" :
        required(input.text,kind==="arrival"?sizes.arrival:sizes.message);
      const args = {kind,text};
      if (kind === "arrival") args.pickup = required(input.pickup, sizes.pickup);
      if (kind === "reply") {
        args.noticeId = required(input.noticeId, 160);
        if (!(await getSnapshot(scope)).notices.some(n=>n.id===args.noticeId)) throw fail("not_found");
        if (actor?.accountId!==currentProfile()?.accountId) throw fail("operation_conflict");
      }
      if(photo) args.hasPhoto=true;
      const mediaKey=photoKey(scope,input.operationId);
      const old = storage.getItem(key);
      if (old !== null) {
        const existing=JSON.parse(old), owner=localAuthor(existing);
        if ((actor?.accountId && owner && owner!==actor.accountId) || existing.fingerprint!==JSON.stringify(args) ||
            (photo && storage.getItem(mediaKey)!==photo)) throw fail("operation_conflict");
        return getSnapshot(scope);
      }
      const admin = kind === "arrival";
      const sequence = events(scope).reduce((max,event)=>Math.max(max,event.sequence||0),0)+1;
      const record = {...args,id:input.operationId,createdAt:now(),sequence,fingerprint:JSON.stringify(args),
        authorName:admin?"管理员":"我",authorRole:admin?"admin":"student",authorKey:admin?"local-admin":"local-me",isMine:!admin};
      const profile = !admin && actor;
      if (profile?.accountId) {
        record.profileAccount=profile.accountId;
        record.authorKey=profile.accountId;
        record.authorName=profile.nickname || "同学";
      }
      try {
        if(photo)storage.setItem(mediaKey,photo);
        storage.setItem(key,JSON.stringify(record));
      } catch {
        if(photo && !storage.getItem(key)) storage.removeItem?.(mediaKey);
        throw fail("local_storage_unavailable");
      }
      return getSnapshot(scope);
    }
    function getPhotoURL(scope,id) {
      if(!idPattern.test(id))return null;
      const bytes=storage.getItem(photoKey(scope,id));
      return bytes?"data:image/jpeg;base64,"+bytes:null;
    }
    return {getSnapshot,getPhotoURL, postArrival:(s,i)=>write(s,i,"arrival"), postReply:(s,i)=>write(s,i,"reply"),
      postMessage:(s,i)=>write(s,i,"message")};
  }

  function httpService(fetcher) {
    async function call(scope, kind, fields) {
      scopeKey(scope);
      const url = "/api/runs/"+encodeURIComponent(scope.runId)+"/reminders?"+
        new URLSearchParams({campus:scope.campus,day:scope.day}).toString();
      const options = {method:kind?"POST":"GET",credentials:"same-origin",cache:"no-store"};
      if (kind) {
        const body = {kind,operationId:fields.operationId,text:fields.text};
        if(kind==="message" && fields.photo) body.photo={mime:"image/jpeg",data:photoData(fields.photo)};
        if (kind === "arrival") body.pickup=fields.pickup;
        if (kind === "reply") body.noticeId=fields.noticeId;
        options.headers={"Content-Type":"application/json"};
        options.body=JSON.stringify(body);
      }
      const controller=new AbortController();
      options.signal=controller.signal;
      const timer=setTimeout(()=>controller.abort(),12000);
      try {
        const response=await fetcher(url,options);
        const data=await response.json().catch(()=>null);
        if(!response.ok) throw fail(data?.error || (response.status===401?"sign_in_required":"temporarily_unavailable"));
        if(!data?.viewer || !Array.isArray(data.notices) || !Array.isArray(data.messages)) throw fail("temporarily_unavailable");
        return data;
      } finally { clearTimeout(timer); }
    }
    return {getSnapshot:s=>call(s),postArrival:(s,i)=>call(s,"arrival",i),
      postReply:(s,i)=>call(s,"reply",i),postMessage:(s,i)=>call(s,"message",i)};
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports={localService,httpService,memoryStorage,timeline,photoData};
  }
  if (!root?.document) return;

  let pane, local, lastContext, volatile=false;
  function localForPage(now) {
    if (!local) {
      let storage;
      try {
        storage=root.FoodBuddiesStandalone?.storage || root.localStorage;
        if (!storage) throw Error();
        const probe=prefix+"test."+root.crypto.randomUUID();
        storage.setItem(probe,"1"); storage.removeItem(probe);
        volatile=!!root.FoodBuddiesStandalone?.volatileOrders;
      } catch { storage=memoryStorage(); volatile=true; }
      local=localService(storage,()=>localNow(),()=>root.BaoProfile?.identity());
    }
    localNow=now || Date.now;
    return local;
  }
  let localNow=Date.now;

  const english=()=>root.FoodBudiesLocale?.get?.()==="en" || root.document.documentElement.lang==="en";
  const tr=(zh,en)=>english()?en:zh;
  function el(tag,cls,text) {
    const node=root.document.createElement(tag);
    if(cls)node.className=cls;
    if(text != null)node.textContent=text;
    return node;
  }
  function label(node,zh,en) {
    node.textContent=tr(zh,en);
    node.setAttribute("data-en",en);
    return node;
  }
  function content(tag,cls,text) {
    const node=el(tag,cls,text);
    node.setAttribute("translate","no");
    return node;
  }
  const icons={
    camera:'<path d="M7.5 6.5 9 4h6l1.5 2.5H20a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18V8A1.5 1.5 0 0 1 4 6.5Z"/><circle cx="12" cy="13" r="3.4"/>',
    megaphone:'<path d="m3 10 13-5v14L3 14Zm4 5 1 5h3l-1.5-4.2M19 8l2-1m-2 9 2 1"/>',
    send:'<path d="M12 19V5m-6 6 6-6 6 6"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
    pin:'<path d="M19 10c0 4-7 11-7 11S5 14 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/>',
    bowl:'<path d="M3 11h18a9 9 0 0 1-18 0Zm4 9h10M8 7c-2-2 2-2 1-4m4 4c-2-2 2-2 1-4"/>',
    reply:'<path d="m10 6-6 5 6 5m-6-5h9c4 0 7 2 7 6"/>'
  };
  function icon(type) {
    const svg=root.document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
    svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");
    svg.setAttribute("stroke-width","1.8");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
    svg.innerHTML=icons[type];return svg;
  }
  function command(name,caption,glyph,handler,cls="chat-tool"){
    const b=el("button",cls);b.type="button";b.dataset.reminderAction=name;
    b.setAttribute("aria-label",caption);b.title=caption;b.append(icon(glyph));
    if(handler)b.addEventListener("click",handler);return b;
  }
  function stamp(ms) {
    const d=new Date(ms),node=el("time","reminder-time");
    if(Number.isFinite(+d)){
      node.dateTime=d.toISOString();node.textContent=new Intl.DateTimeFormat(english()?"en-US":"zh-CN",
        {timeZone:"America/Chicago",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(d);
    }
    return node;
  }
  function safeURL(value){
    if(typeof value!=="string" || !value.trim())return "";
    try{
      const u=new URL(value,root.location.href);
      return ["https:","http:"].includes(u.protocol) && u.origin===root.location.origin && !u.username && !u.password ? u.href:"";
    }catch{return "";}
  }
  const errors={
    sign_in_required:["请先登录","Sign in to continue"],forbidden:["当前账号没有此权限","Your account doesn't have permission"],
    not_found:["这条通知已不可用","This notice is no longer available"],invalid_reminder:["请检查填写的内容","Check the fields"],
    operation_conflict:["内容已更改，请重新发送","The message changed. Send again."],invalid_photo:["请选择一张可读取的图片","Choose a readable image"],
    local_storage_unavailable:["本机空间不足，消息尚未发送","Device storage is full. Your message is still here."],
    temporarily_unavailable:["暂时无法连接","Unable to connect"]
  };
  function reportError(p,err){p.error=errors[err?.code] || errors.temporarily_unavailable;}
  async function normalizePhoto(file) {
    if(!file || !/^image\//.test(file.type) || file.size>32*1024*1024)throw fail("invalid_photo");
    const url=URL.createObjectURL(file),img=new Image();
    try{
      await new Promise((ok,bad)=>{img.onload=ok;img.onerror=bad;img.src=url;});
      let scale=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight));
      const canvas=el("canvas");
      for(let pass=0;pass<4;pass++,scale*=.72){
        canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
        canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
        const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        for(const quality of [.86,.68,.48]){
          const image=canvas.toDataURL("image/jpeg",quality);
          if(!image.startsWith("data:image/jpeg;base64,"))throw fail("invalid_photo");
          const data=image.slice(23);
          if(data.length<=4*Math.ceil(photoLimit/3))return {mime:"image/jpeg",data:photoData({mime:"image/jpeg",data})};
        }
      }
      throw fail("invalid_photo");
    }catch{throw fail("invalid_photo");}finally{URL.revokeObjectURL(url);}
  }
  function shownName(entry){
    if(entry.own)return root.BaoProfile?.identity?.()?.nickname || tr("我","Me");
    const publicName=entry.profileAccount && root.BaoProfile?.publicAuthor?.(entry.profileAccount)?.nickname;
    if(publicName)return publicName;
    if(entry.authorName && !["管理员","Admin","同学","Student"].includes(entry.authorName))return entry.authorName;
    return entry.authorRole==="admin"?tr("管理员","Admin"):tr("同学","Student");
  }
  function draftFor(p){
    const key=p.mode+"/"+(p.notice?.id||"");
    if(!p.drafts.has(key))p.drafts.set(key,{text:"",pickup:"",photo:null,operationId:null});
    return p.drafts.get(key);
  }
  function mode(p,next,notice=null,focus=true){
    if(p.busy || p.processing)return;
    p.mode=next;p.notice=notice;p.error=null;p.composerKey=null;renderComposer(p);
    if(focus)p.form?.elements.namedItem(next==="arrival"?"pickup":"text")?.focus({preventScroll:true});
  }
  function mention(p,entry){
    if(p.mode==="arrival" || !p.data?.viewer.canReply)return;
    const input=p.form?.elements.namedItem("text");if(!input)return;
    const start=input.selectionStart,end=input.selectionEnd,str="@"+shownName(entry)+" ";
    if(input.value.length-(end-start)+str.length>input.maxLength)return;
    input.setRangeText(str,start,end,"end");input.dispatchEvent(new Event("input",{bubbles:true}));input.focus({preventScroll:true});
  }
  function sampleRows(p){
    if(!p.demo)return [];
    if(p.sampleAt==null){
      const now=localNow(),all=[...p.data.messages,...p.data.notices];
      p.sampleAt=Math.min(now,...all.map(m=>m.createdAt))-4*60000;
    }
    return [
      {id:"sample-he",authorKey:"sample-he",authorName:"小禾",text:"今天也有五刀盒饭吗？",createdAt:p.sampleAt},
      {id:"sample-lin",authorKey:"sample-lin",authorName:"小林",text:"有，我刚选好。",createdAt:p.sampleAt+60000}
    ].map(m=>({...m,authorRole:"student",sample:true}));
  }
  function openPhoto(p,url){
    const dialog=el("dialog","chat-photo-viewer");
    const img=el("img");img.alt=tr("聊天图片","Chat photo");img.src=url;
    dialog.append(command("close-photo",tr("关闭","Close"),"close",()=>dialog.close()),img);
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    dialog.addEventListener("click",e=>{if(e.target===dialog)dialog.close();});
    p.element.append(dialog);dialog.showModal();
  }
  function entryNode(p,e,first){
    const cls={arrival:"reminder-notice",message:"reminder-message",reply:"reminder-reply"}[e.kind];
    const row=el("li","chat-row "+cls);row.dataset.own=String(e.own);row.dataset.id=e.id;
    row.dataset.group=String(e.showSender||first);row.dataset.kind=e.kind;
    const group=first || e.showSender, name=shownName(e), named=!["同学","Student","管理员","Admin"].includes(name);
    const main=el("div","chat-main");
    if(!e.own && group){
      const avatar=el(named?"button":"span","chat-avatar");avatar.dataset.tone=String(Array.from(e.authorKey || e.authorName || "A").reduce((v,c)=>v+c.codePointAt(0),0)%4);
      if(e.authorRole==="admin")avatar.dataset.tone="admin";
      const publicAvatar=e.profileAccount && root.BaoProfile?.publicAuthor?.(e.profileAccount)?.avatar;
      const photo=publicAvatar || safeURL(e.avatarURL || e.avatarUrl);
      if(e.authorRole==="admin")avatar.append(icon("bowl"));
      else avatar.textContent=Array.from(name)[0] || "·";
      if(photo){const img=el("img");img.alt="";img.src=photo;img.addEventListener("error",()=>img.remove(),{once:true});avatar.append(img);}
      if(named){avatar.type="button";avatar.setAttribute("aria-label","@"+name);avatar.addEventListener("click",()=>mention(p,e));}else avatar.setAttribute("aria-hidden","true");
      row.append(avatar);
      const sender=el("div","chat-sender"),by=content(named?"button":"span","chat-name",name);
      if(named){by.type="button";by.addEventListener("click",()=>mention(p,e));}
      if(e.authorRole==="admin" && !named)by.classList.add("reminder-admin");sender.append(by);
      if(e.authorRole==="admin" && named)sender.append(label(el("span","reminder-admin"),"管理员","Admin"));
      if(e.sample)sender.append(label(el("small","chat-demo-mark"),"示例","Demo"));
      main.append(sender);
    }
    const bubble=el("div","chat-bubble");
    if(e.kind==="arrival"){
      const head=el("div","chat-arrival-title");head.append(icon("bowl"),label(el("b"),"餐到了","Meal arrived"));
      if(e.own || !group)head.append(label(el("small","reminder-admin"),"管理员","Admin"));
      bubble.append(head);
      const spot=el("div","chat-arrival-spot");spot.append(icon("pin"),content("strong","reminder-pickup",e.pickup));bubble.append(spot);
    }
    if(e.kind==="reply"){
      const quote=el("div","chat-quoted");quote.append(icon("reply"),content("span","",e.parent.pickup));bubble.append(quote);
    }
    if(e.text)bubble.append(content("p","reminder-copy",e.text));
    if(e.hasPhoto || e.photoURL){
      const url=p.demo?p.service.getPhotoURL(p.scope,e.id):safeURL(e.photoURL);
      if(url){const view=el("button","chat-photo-button"),img=el("img","chat-image");
        view.type="button";view.setAttribute("aria-label",tr("查看图片","View photo"));img.alt=tr("聊天图片","Chat photo");
        img.loading="lazy";img.decoding="async";img.src=url;
        view.append(img);view.addEventListener("click",()=>openPhoto(p,url));bubble.append(view);}
    }
    if(e.kind==="arrival" && p.data.viewer.canReply)bubble.append(command("thread",tr("回复到餐通知","Reply to arrival"),"reply",()=>mode(p,"reply",e),"chat-reply-to"));
    main.append(bubble);row.append(main);
    if(e.own && group){
      const profile=root.BaoProfile?.identity();
      if(profile?.nickname){
        const sender=el("div","chat-sender");
        sender.append(content("span","chat-name",profile.nickname));main.prepend(sender);
      }
      if(profile?.avatar){
        const avatar=el("span","chat-avatar"),image=el("img");
        image.alt="";image.src=profile.avatar;avatar.setAttribute("aria-hidden","true");
        avatar.append(image);row.append(avatar);
      }
    }
    return row;
  }

  function renderHistory(p,forceBottom=false){
    const history=p.history,list=p.list;
    if(!p.data || !history)return;
    const follow=forceBottom || !p.painted || history.scrollHeight-history.scrollTop-history.clientHeight<48;
    const top=history.getBoundingClientRect().top;
    const anchor=follow?null:[...list.querySelectorAll(".chat-row")].find(r=>r.getBoundingClientRect().bottom>top);
    const anchorId=anchor?.dataset.id,offset=anchor?.getBoundingClientRect().top;
    const entries=timeline({...p.data,messages:[...sampleRows(p),...p.data.messages]},p.demo);
    // Keep the oldest visible item as new activity arrives while someone reads back.
    if(!follow && p.oldest){const at=entries.findIndex(r=>r.id===p.oldest);if(at>=0)p.limit=Math.max(p.limit,entries.length-at);}
    const start=Math.max(0,entries.length-p.limit),frag=document.createDocumentFragment();
    p.hasOlder=start>0;p.oldest=entries[start]?.id;
    if(start){
      const earlier=label(el("button","chat-earlier"),"更早消息","Earlier messages");
      earlier.type="button";earlier.dataset.reminderAction="earlier";earlier.onclick=()=>{p.limit+=40;renderHistory(p);};frag.append(earlier);
    }
    for(let i=start;i<entries.length;i++){
      if(entries[i].showTime || i===start){const t=el("li","chat-time");t.append(stamp(entries[i].createdAt));frag.append(t);}
      frag.append(entryNode(p,entries[i],i===start));
    }
    list.replaceChildren(frag);p.painted=true;
    if(follow)history.scrollTop=history.scrollHeight;
    else if(anchorId){
      const next=[...list.querySelectorAll(".chat-row")].find(r=>r.dataset.id===anchorId);
      if(next)history.scrollTop+=next.getBoundingClientRect().top-offset;
    }
  }
  function mount(p){
    const box=el("div","campus-chat");
    p.history=el("div","campus-chat-history");p.history.tabIndex=0;
    p.list=el("ol","chat-list");p.history.append(p.list);
    p.history.addEventListener("scroll",()=>{
      if(p.active && p.painted && p.hasOlder && p.history.scrollTop<16 && p.history.scrollHeight>p.history.clientHeight){
        p.limit+=40;renderHistory(p);
      }
    },{passive:true});
    p.controls=el("div","chat-controls");p.feedback=el("div","chat-feedback");
    p.feedback.setAttribute("role","status");p.composer=el("div","chat-composer");
    p.controls.append(p.feedback,p.composer);box.append(p.history,p.controls);
    p.element.replaceChildren(box);
  }
  function updateSend(p,draft){
    const send=p.form?.querySelector('[data-reminder-action="send"]');
    if(send)send.disabled=!!(p.busy||p.processing) || !(draft.text.trim() || draft.photo) || (p.mode==="arrival" && !draft.pickup.trim());
  }
  function renderAttachment(p,draft,part){
    part.replaceChildren();part.hidden=!draft.photo;
    if(!draft.photo)return;
    const img=el("img");img.alt=tr("待发送图片","Attached photo");img.src="data:image/jpeg;base64,"+draft.photo.data;
    part.append(img,command("remove-photo",tr("移除图片","Remove photo"),"close",()=>{
      if(p.busy)return;draft.photo=null;draft.operationId=null;renderAttachment(p,draft,part);updateSend(p,draft);
    }));
  }
  function renderFeedback(p){
    p.feedback.replaceChildren();p.feedback.hidden=!p.error;
    if(p.error){
      const refresh=label(el("button","chat-retry"),"重试","Retry");
      refresh.type="button";refresh.onclick=()=>{p.error=null;renderFeedback(p);sync(p);};
      p.feedback.append(label(el("span"),...p.error),refresh);
    }
  }
  function translateComposer(p){
    const form=p.form;if(!form)return;
    const ordinary=tr("写消息…","Message…"),reply=tr("写回复…","Write a reply…"),arrival=tr("到餐消息…","Arrival message…");
    for(const [name,title] of [["text",p.mode==="arrival"?arrival:p.mode==="reply"?reply:ordinary],["pickup",tr("取餐点","Pickup spot")]]){
      const field=form.elements.namedItem(name);if(field){field.placeholder=title;field.setAttribute("aria-label",title);}
    }
    const captions={"pick-photo":tr("添加图片","Add photo"),"remove-photo":tr("移除图片","Remove photo"),
      compose:p.demo?tr("模拟到餐通知","Simulate arrival"):tr("发布到餐通知","Post arrival"),
      "cancel-quote":tr("取消","Cancel"),send:tr("发送","Send")};
    for(const b of form.querySelectorAll("[data-reminder-action]")){
      const title=captions[b.dataset.reminderAction];if(title){b.title=title;b.setAttribute("aria-label",title);}
    }
    const ctx=form.querySelector(".chat-mode-label");
    if(ctx && p.mode==="reply")label(ctx,"回复","Replying to");
    if(ctx && p.mode==="arrival")label(ctx,p.demo?"模拟到餐通知":"到餐通知",p.demo?"Simulated arrival":"Arrival notice");
    const photo=form.querySelector("[data-chat-photo]"),img=form.querySelector(".chat-attachment img");
    if(photo)photo.setAttribute("aria-label",captions["pick-photo"]);if(img)img.alt=tr("待发送图片","Attached photo");
  }
  function renderComposer(p){
    if(!p.composer)return;
    const viewer=p.data?.viewer;
    const canWrite=viewer?.canReply || viewer?.canPostArrival;
    if(p.mode==="arrival" && !viewer?.canPostArrival)p.mode="message";
    const key=[p.mode,p.notice?.id,viewer?.canReply,viewer?.canPostArrival].join(":");
    if(key===p.composerKey){
      if(p.formLanguage!==p.language){p.formLanguage=p.language;translateComposer(p);}
      return;
    }
    if(p.ime){p.needsComposer=true;return;}
    const previous=p.form,active=root.document.activeElement;
    const focused=previous?.contains(active) && ["text","pickup"].includes(active.name)?active.name:null;
    const selection=focused?[active.selectionStart,active.selectionEnd]:null;
    p.composerKey=key;p.formLanguage=p.language;p.composer.replaceChildren();p.form=null;
    if(!canWrite)return;
    const kind=p.mode,draft=draftFor(p),form=el("form","reminder-form");
    form.dataset.reminderForm=kind;p.form=form;
    const field=(tag,name,placeholder,max)=>{
      const n=el(tag,"chat-input");n.placeholder=placeholder;n.setAttribute("aria-label",placeholder);
      n.setAttribute("translate","no");n.name=name;n.maxLength=max;n.value=draft[name];n.disabled=!!p.busy;
      if(tag==="textarea")n.rows=1;
      n.addEventListener("input",()=>{draft[name]=n.value;draft.operationId=null;updateSend(p,draft);});
      n.addEventListener("compositionstart",()=>{p.ime=true;});
      n.addEventListener("compositionend",()=>{
        p.ime=false;if(p.needsComposer){p.needsComposer=false;setTimeout(()=>{if(pane===p)renderComposer(p);},0);}
      });
      return n;
    };
    if(kind==="reply" || kind==="arrival"){
      const context=el("div","chat-context");
      if(kind==="arrival"){
        context.append(label(el("small","chat-mode-label"),p.demo?"模拟到餐通知":"到餐通知",p.demo?"Simulated arrival":"Arrival notice"),
          field("input","pickup",tr("取餐点","Pickup spot"),sizes.pickup));
      }else context.append(icon("reply"),label(el("small","chat-mode-label"),"回复","Replying to"),content("span","chat-target",p.notice.pickup));
      context.append(command("cancel-quote",tr("取消","Cancel"),"close",()=>mode(p,"message")));
      form.append(context);
    }
    const attachment=el("div","chat-attachment");attachment.hidden=true;form.append(attachment);
    const bar=el("div","chat-input-bar");
    if(kind==="message"){
      const picker=el("input","chat-file");picker.type="file";picker.accept="image/*";picker.hidden=true;
      picker.dataset.chatPhoto="";picker.setAttribute("aria-label",tr("添加图片","Add photo"));
      const select=command("pick-photo",tr("添加图片","Add photo"),"camera",()=>picker.click());bar.append(select,picker);
      picker.addEventListener("change",async()=>{
        const file=picker.files?.[0];if(!file || p.busy || p.processing)return;
        picker.value="";p.processing=true;p.error=null;updateSend(p,draft);renderFeedback(p);
        try{
          draft.photo=await normalizePhoto(file);draft.operationId=null;
          if(pane===p && p.form===form)renderAttachment(p,draft,attachment);
        }catch(err){if(pane===p)reportError(p,err);}
        finally{
          p.processing=false;if(pane===p){const current=p.form?.querySelector(".chat-attachment");if(current && p.mode==="message")renderAttachment(p,draft,current);updateSend(p,draftFor(p));renderFeedback(p);}
        }
      });
      if(viewer.canPostArrival)form.append(command("compose",p.demo?tr("模拟到餐通知","Simulate arrival"):tr("发布到餐通知","Post arrival"),"megaphone",()=>mode(p,"arrival")));
    }
    const input=field("textarea","text",kind==="arrival"?tr("到餐消息…","Arrival message…"):kind==="reply"?tr("写回复…","Write a reply…"):tr("写消息…","Message…"),kind==="arrival"?sizes.arrival:sizes.message);
    input.addEventListener("keydown",e=>{
      if(e.key==="Enter" && !e.shiftKey && !e.isComposing && e.keyCode!==229 && !p.ime && !p.busy && !p.processing){
        e.preventDefault();form.requestSubmit();
      }
    });
    const send=command("send",tr("发送","Send"),"send",null,"chat-send");send.type="submit";
    bar.prepend(input,send);form.append(bar);p.composer.append(form);
    renderAttachment(p,draft,attachment);updateSend(p,draft);
    if(focused && form.elements.namedItem(focused)){
      const restored=form.elements.namedItem(focused);restored.focus({preventScroll:true});restored.setSelectionRange(...selection);
    }
    form.addEventListener("submit",async e=>{
      e.preventDefault();if(pane!==p || p.ime || p.busy || p.processing || send.disabled)return;
      const allowed=kind==="arrival"?p.data.viewer.canPostArrival:p.data.viewer.canReply;if(!allowed)return;
      const fields={operationId:draft.operationId ||= root.crypto.randomUUID(),text:draft.text};
      if(kind==="arrival")fields.pickup=draft.pickup;
      if(kind==="reply")fields.noticeId=p.notice.id;
      if(kind==="message" && draft.photo)fields.photo=draft.photo;
      const method={arrival:"postArrival",reply:"postReply",message:"postMessage"}[kind];
      p.busy=true;p.request++;p.error=null;renderFeedback(p);
      for(const c of form.elements)c.disabled=true;
      try{
        const data=await p.service[method](p.scope,fields);
        if(pane!==p)return;
        p.drafts.delete(kind+"/"+(p.notice?.id||""));p.mode="message";p.notice=null;
        p.data=data;p.signature=JSON.stringify(data);p.follow=true;
      }catch(err){if(pane===p)reportError(p,err);}
      finally{
        if(pane===p){p.busy=false;p.composerKey=null;render(p);if(!p.active)p.needsPaint=true;}
      }
    });
  }
  function render(p){
    if(!p.active || pane!==p)return;
    if(!p.history)mount(p);
    p.history.setAttribute("aria-label",tr("聊天记录","Chat history"));
    renderComposer(p);renderFeedback(p);renderHistory(p,p.follow);p.follow=false;
  }
  async function sync(p){
    if(pane!==p || !p.active || p.busy || p.loading || root.document.hidden)return;
    const request=++p.request;p.loading=true;
    try{
      const data=await p.service.getSnapshot(p.scope);
      if(pane!==p || !p.active || p.request!==request)return;
      const signature=JSON.stringify(data);
      if(p.signature!==signature || !p.data || p.networkError){
        p.networkError=false;p.error=null;p.data=data;p.signature=signature;render(p);
      }
    }catch(err){
      if(pane===p && p.active && p.request===request){p.networkError=true;reportError(p,err);renderFeedback(p);}
    }finally{p.loading=false;}
  }
  function disconnect(p){
    if(!p)return;
    clearInterval(p.timer);p.unsubscribe?.();p.active=false;p.ime=false;p.request++;p.unsubscribe=null;
  }
  const viewerAccount=demo=>root.BaoProfile?.identity?.()?.accountId || root.FoodBuddiesAccount?.id || (demo?"local-demo":"");
  function update(context){
    const {element,active,demo,campus,runId,day,now}=context;
    if(!element)return;
    lastContext=context;
    const account=viewerAccount(demo);
    if(pane && pane.account!==account){
      disconnect(pane);
      pane.element.replaceChildren();
      pane=null;
    }
    if(!active){if(pane?.active)disconnect(pane);return;}
    const scope={campus,runId,day},key=(demo?"local/":"shared/")+scopeKey(scope);
    if(!pane || pane.key!==key || pane.element!==element) {
      disconnect(pane);
      const service=demo?localForPage(now):root.FoodBudiesReminderAdapter || httpService((...args)=>root.fetch(...args));
      pane={key,scope,service,element,demo,account,active:false,request:0,data:null,drafts:new Map(),mode:"message",limit:40,language:""};
    }
    const p=pane,lang=english()?"en":"zh";
    if(!p.active){
      p.active=true;p.language=lang;render(p);sync(p);
      if(typeof p.service.subscribe==="function")p.unsubscribe=p.service.subscribe(p.scope,()=>sync(p));
      p.timer=setInterval(()=>sync(p),5000);
    }else if(lang!==p.language){p.language=lang;render(p);}
  }
  root.addEventListener("storage",e=>{if(!e.key || e.key.includes(prefix))if(pane?.active)sync(pane);});
  root.document.addEventListener("visibilitychange",()=>{if(pane?.active)sync(pane);});
  root.document.addEventListener("foodbudies:languagechange",()=>{if(pane?.active){pane.language=english()?"en":"zh";render(pane);}});
  root.addEventListener("bao-profile-change",()=>{
    if(!lastContext || !pane)return;
    if(pane.account!==viewerAccount(lastContext.demo))update(lastContext);
    else if(pane.active)renderHistory(pane);
  });
  root.FoodBuddiesReminderHall={update};
  root.dispatchEvent(new Event("foodbudies:reminders-ready"));
})(typeof window==="undefined"?null:window);

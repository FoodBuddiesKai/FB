(function (root) {
  "use strict";
  const looks = {
    classic: {zh:"原味", en:"Classic", image:"assets/miner.png"},
    sprout: {zh:"青芽", en:"Sprout", image:"assets/bao-sprout.png"},
    chef: {zh:"小厨", en:"Chef", image:"assets/bao-chef.png"}
  };
  const prefix = "foodbudies.profile.v1.";
  const memory = new Map();
  const noAccount = "guest:" + (root.crypto?.randomUUID?.() || Math.random().toString(36).slice(2));
  let suppliedId;
  let page, account, mode = "overview", draft = null, preview = null, rows = null;
  let status = "", pendingPhoto = false, photoSequence = 0, querySequence = 0, communityTimer;
  const en = () => (root.FoodBudiesLocale?.get() || document.documentElement.lang) === "en";
  const say = (zh, english) => en() ? english : zh;
  const isVisible = () => !!page && !page.hidden && !page.closest("[hidden]");

  function accountId() {
    const actor = suppliedId !== undefined ? suppliedId : root.FoodBuddiesAccount?.id;
    if (typeof actor === "string" && actor.trim()) return actor.trim();
    return root.FoodBuddiesLocalPrototype === false ? noAccount : "local-demo";
  }
  function storage() { return root.FoodBuddiesStandalone?.storage || root.localStorage; }
  function validAvatar(value) {
    return typeof value === "string" && value.length < 400000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value);
  }
  function readPerson(id) {
    if (!memory.has(id)) {
      let saved = null;
      if (id !== noAccount) {
        try { saved = JSON.parse(storage().getItem(prefix + encodeURIComponent(id))); } catch {}
      }
      memory.set(id, {
        accountId:id, nickname:typeof saved?.nickname === "string" ? saved.nickname : "",
        avatar:validAvatar(saved?.avatar) ? saved.avatar : "",
        skin:Object.hasOwn(looks, saved?.skin) ? saved.skin : "classic"
      });
    }
    return {...memory.get(id)};
  }
  function identity() { return readPerson(accountId()); }
  function publicAuthor(id) {
    if (typeof id!=="string" || !id) return null;
    const {nickname,avatar}=readPerson(id);
    return nickname || avatar ? {nickname,avatar} : null;
  }
  function save(patch) {
    const value = {...identity(), ...patch};
    if (value.accountId !== noAccount) {
      try { storage().setItem(prefix + encodeURIComponent(value.accountId), JSON.stringify(value)); }
      catch { status="save-error"; return false; }
    }
    memory.set(value.accountId, value);
    applyAppearance();
    root.dispatchEvent(new CustomEvent("bao-profile-change", {detail:{...value}}));
    return true;
  }
  function applyAppearance() {
    const skin = identity().skin, url=looks[skin].image;
    document.documentElement.dataset.baoSkin = skin;
    for (const image of document.querySelectorAll("#minerSprite img")) {
      if (image.getAttribute("src") !== url) image.setAttribute("src",url);
    }
    const title = document.getElementById("minerChatTitle");
    if (title) title.style.setProperty("--bao-chat-image", 'url("' + url + '")');
  }
  function node(tag, cls, text) {
    const el=document.createElement(tag);
    if (cls) el.className=cls;
    if (text !== undefined) el.textContent=text;
    return el;
  }
  function button(label, action, cls) {
    const b=node("button",cls,label);
    b.type="button";
    if (action) b.dataset.baoAction=action;
    return b;
  }
  function gravatar(person, size="") {
    const a=node("span","bao-avatar " + size);
    if (person.avatar) {
      const img=node("img");img.src=person.avatar;img.alt="";a.append(img);
    } else {
      const name=person.nickname || say("饭搭子","Food buddy");
      a.textContent=graphemes(name)[0]?.toLocaleUpperCase() || "B";
    }
    a.setAttribute("aria-hidden","true");
    return a;
  }
  function graphemes(text) {
    return typeof Intl.Segmenter === "function" ? Array.from(new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(text),x=>x.segment) : Array.from(text);
  }
  function actions(primary, saveId, cancelId) {
    const line=node("div","bao-actions");
    line.append(button(say("取消","Cancel"),cancelId,"bao-secondary"),button(primary,saveId,"bao-primary"));
    return line;
  }
  function statusLine() {
    const box=node("p","bao-status");box.setAttribute("role","status");box.dataset.baoStatus="";
    const labels={
      "save-error":["无法保存，请稍后再试。","Couldn’t save. Please try again."],
      "filename":["请选择 10 MB 以内的图片。","Choose an image under 10 MB."],
      "decode":["无法打开这张图片，请换一张。","This image couldn’t be opened. Choose another."],
      "nickname":["昵称最多 24 个字符。","Use up to 24 characters."],
      "loading-photo":["正在读取图片…","Reading image…"],
      "missing":["帖子已不可用。","This post is no longer available."],
      "activity-error":["暂时无法加载。","Couldn’t load the posts."]
    };
    if (labels[status]) box.textContent=say(...labels[status]);
    else box.hidden=true;
    return box;
  }
  function showStatus(code) {
    status=code;
    const box=page?.querySelector("[data-bao-status]");
    if (box) box.replaceWith(statusLine());
  }
  function shellName(p) {return p.nickname || say("饭搭子","Food buddy");}
  function back() {return button(say("‹ 返回","‹ Back"),"back","bao-back");}
  function overview() {
    const frag=document.createDocumentFragment(), person=identity();
    const card=button(null,"edit","bao-identity");
    card.setAttribute("aria-label",say("编辑个人资料","Edit profile"));
    card.append(gravatar(person),node("strong","bao-name",shellName(person)),node("span","bao-edit-mark","✎"));
    const look=node("section","bao-looks");
    look.append(node("h3",null,say("搭搭的造型","DaDa’s look")));
    const options=node("div","bao-look-grid");
    options.setAttribute("role","group");options.setAttribute("aria-label",say("搭搭的造型","DaDa’s look"));
    for (const [key, style] of Object.entries(looks)) {
      const on=key===(preview || person.skin), opt=button(null,null,"bao-look");
      opt.dataset.baoSkin=key;opt.setAttribute("aria-pressed",String(on));
      const portrait=node("span","bao-portrait bao-color-"+key),img=node("img");img.src=style.image;img.alt="";
      portrait.append(img);if (on) portrait.append(node("i","bao-check","✓"));
      opt.append(portrait,node("span","bao-look-label",en()?style.en:style.zh));options.append(opt);
    }
    look.append(options);
    if (preview && preview!==person.skin) look.append(actions(say("保存","Save"),"save-skin","cancel-skin"));
    const links=node("div","bao-links");
    for (const [id,title] of [["likes",say("我赞过的","Liked posts")],["posts",say("我的帖子","My posts")]]) {
      const b=button(null,null,"bao-link");b.dataset.baoActivity=id;
      b.append(node("span",null,title),node("span","bao-chevron","›"));links.append(b);
    }
    frag.append(card,look,links,statusLine());return frag;
  }
  function editor() {
    const form=node("form","bao-editor");
    const heading=node("div","bao-section-heading");heading.append(back(),node("h3",null,say("编辑资料","Edit profile")));form.append(heading);
    const media=node("div","bao-edit-avatar");
    const photo=button(null,"pick-avatar","bao-avatar-button");photo.append(gravatar(draft,"bao-large"));
    photo.setAttribute("aria-label",say("选择头像","Choose profile photo"));
    const photoFile=node("input","bao-file");photoFile.id="baoAvatarUpload";photoFile.type="file";photoFile.accept="image/*";photoFile.tabIndex=-1;
    const caption=button(draft.avatar?say("更换头像","Change photo"):say("选择头像","Choose photo"),"pick-avatar","bao-text-action");
    media.append(photo,photoFile,caption);
    if (draft.avatar) media.append(button(say("移除头像","Remove photo"),"remove-avatar","bao-text-action"));
    const label=node("label","bao-field",say("昵称","Nickname"));label.htmlFor="baoNickname";
    const name=node("input","bao-input");name.type="text";name.id="baoNickname";name.autocomplete="nickname";name.value=draft.nickname;name.placeholder=say("饭搭子","Food buddy");name.enterKeyHint="done";
    const buttons=actions(say("保存","Save"),"save-profile","cancel-profile");
    buttons.lastChild.type="submit";buttons.lastChild.disabled=pendingPhoto;
    form.append(media,label,name,statusLine(),buttons);return form;
  }
  function activity() {
    const area=node("section","bao-activity");
    const head=node("div","bao-section-heading");
    head.append(back(),node("h3",null,mode==="likes"?say("我赞过的","Liked posts"):say("我的帖子","My posts")));
    area.append(head);
    if (rows===null) {
      area.append(node("p","bao-empty",say("加载中…","Loading…")));area.setAttribute("aria-busy","true");
    } else if (rows.length===0 && !status) {
      area.append(node("p","bao-empty",mode==="likes"?say("还没有赞过帖子","No liked posts yet"):say("还没有发过帖子","No posts yet")));
    } else {
      for (const r of rows) {
        const title=r.text?.trim() || r.items?.find(i=>i.name)?.name || (r.mediaType?.startsWith("video/")?say("视频帖子","Video post"):say("图片帖子","Photo post"));
        const b=button(null,null,"bao-activity-item");b.dataset.baoPost=r.id;
        b.append(node("span","bao-post-title",title),node("span","bao-chevron","›"));
        area.append(b);
      }
    }
    area.append(statusLine());
    if (status==="activity-error") area.append(button(say("重试","Retry"),"retry","bao-text-action"));
    return area;
  }
  function currentToken() {
    const e=document.activeElement;
    if (!e || !page?.contains(e)) return null;
    const key=e.id ? {field:e.id} : e.dataset.baoSkin ? {skin:e.dataset.baoSkin} : e.dataset.baoActivity ? {activity:e.dataset.baoActivity} : e.dataset.baoPost ? {post:e.dataset.baoPost} : e.dataset.baoAction ? {action:e.dataset.baoAction} : null;
    if (key && e.id==="baoNickname") {key.start=e.selectionStart;key.end=e.selectionEnd;}
    return key;
  }
  function restoreFocus(key) {
    if (!key || !isVisible()) return;
    const sel=key.field?'#'+key.field:key.skin?'[data-bao-skin="'+key.skin+'"]':key.activity?'[data-bao-activity="'+key.activity+'"]':'[data-bao-action="'+key.action+'"]';
    const el=key.post ? Array.from(page.querySelectorAll("[data-bao-post]")).find(b=>b.dataset.baoPost===key.post) : page.querySelector(sel);
    if (!el) return;
    el.focus({preventScroll:true});
    if (key.start!=null) el.setSelectionRange(key.start,key.end);
  }
  function draw(focus) {
    if (!page) return;
    page.replaceChildren(mode==="edit"?editor():mode==="overview"?overview():activity());
    restoreFocus(focus);
  }
  function reset() {
    ++photoSequence;++querySequence;mode="overview";draft=null;rows=null;preview=null;status="";pendingPhoto=false;
  }
  async function refreshActivity() {
    if (!isVisible() || (mode!=="likes" && mode!=="posts")) return;
    const t=++querySequence,kind=mode,id=account;
    try {
      const api=root.FoodBuddiesCommunity;
      if (!api?.activity) throw new Error("unavailable");
      const result=await api.activity(kind);
      if (t!==querySequence || mode!==kind || account!==id) return;
      const next=Array.isArray(result)?result:[];
      // Displayed row content is deliberately independent of comment/like counters.
      const same=rows && next.length===rows.length && next.every((r,i)=>{
        const old=rows[i];
        return old.id===r.id && old.text===r.text && old.mediaType===r.mediaType &&
          old.items?.[0]?.name===r.items?.[0]?.name;
      });
      if (same && !status) return;
      rows=next;status="";
    } catch {
      if (t!==querySequence || mode!==kind || account!==id) return;
      rows=[];status="activity-error";
    }
    if (isVisible()) draw(currentToken());
  }
  async function readPhoto(file) {
    const t=++photoSequence;pendingPhoto=false;
    if (mode!=="edit") return;
    const submitButton=page.querySelector("[data-bao-action=save-profile]");
    submitButton.disabled=false;
    if (!file) {showStatus("");return;}
    if (!file.type.startsWith("image/") || file.size>10*1024*1024) {showStatus("filename");return;}
    pendingPhoto=true;submitButton.disabled=true;
    showStatus("loading-photo");
    const url=URL.createObjectURL(file);
    try {
      const img=new Image();
      await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url;});
      if (!img.naturalWidth || !img.naturalHeight) throw new Error("image");
      const side=Math.min(img.naturalWidth,img.naturalHeight);
      const canvas=document.createElement("canvas");canvas.width=256;canvas.height=256;
      const ctx=canvas.getContext("2d");ctx.fillStyle="#fff8e9";ctx.fillRect(0,0,256,256);
      ctx.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,256,256);
      if (t===photoSequence && draft) {draft.avatar=canvas.toDataURL("image/jpeg",.82);status="";}
    } catch {if (t===photoSequence) status="decode";}
    finally {
      URL.revokeObjectURL(url);
      if (t===photoSequence && draft) {pendingPhoto=false;if (isVisible()) draw({action:"pick-avatar"});}
    }
  }
  function submit(e) {
    e.preventDefault();if (mode!=="edit" || !draft || pendingPhoto || account!==accountId()) return;
    const nickname=draft.nickname.trim();
    if (graphemes(nickname).length>24) {showStatus("nickname");page.querySelector("#baoNickname").focus();return;}
    if (!save({nickname,avatar:draft.avatar})) {showStatus(status);return;}
    reset();draw({action:"edit"});
  }
  async function click(e) {
    const b=e.target.closest("button");if (!b || !page.contains(b)) return;
    const {baoAction:a,baoActivity:k,baoSkin:s,baoPost:post}=b.dataset;
    if (s) {preview=s;status="";draw({skin:s});return;}
    if (k) {mode=k;rows=null;status="";draw({action:"back"});await refreshActivity();return;}
    if (post) {
      try {
        const opened=await root.FoodBuddiesCommunity?.openActivity(post);
        if (!opened && isVisible()) showStatus("missing");
      } catch {if (isVisible()) showStatus("missing");}
      return;
    }
    if (a==="edit") {mode="edit";draft={...identity()};status="";draw({field:"baoNickname"});}
    if (a==="back" || a==="cancel-profile") {const prev=mode;reset();draw(prev==="edit"?{action:"edit"}:{activity:prev});}
    if (a==="pick-avatar") page.querySelector("#baoAvatarUpload").click();
    if (a==="remove-avatar") {++photoSequence;pendingPhoto=false;draft.avatar="";status="";draw({action:"pick-avatar"});}
    if (a==="save-skin" && preview) {
      const changed=preview;
      if (save({skin:changed})) {preview=null;status="";draw({skin:changed});} else showStatus(status);
    }
    if (a==="cancel-skin") {preview=null;status="";draw({skin:identity().skin});}
    if (a==="retry") {rows=null;status="";draw({action:"back"});await refreshActivity();}
  }
  function render(target) {
    if (!target) return;
    const first=page!==target;
    if (first) {
      page=target;page.setAttribute("translate","no");
      page.addEventListener("click",click);page.addEventListener("submit",submit);
      page.addEventListener("input",ev=>{if(ev.target.id==="baoNickname" && draft)draft.nickname=ev.target.value;});
      page.addEventListener("change",ev=>{if(ev.target.id==="baoAvatarUpload")void readPhoto(ev.target.files?.[0]);});
    }
    const next=accountId(),changed=next!==account;
    if (changed) {account=next;reset();applyAppearance();}
    if (first || changed || !page.childElementCount) draw();
    else if (mode==="likes" || mode==="posts") void refreshActivity();
    else if (isVisible()) draw(currentToken());
  }
  function updateProfile() {
    const now=identity();
    if (now.accountId!==account) {account=now.accountId;reset();}
    applyAppearance();
    if (isVisible() && mode!=="edit") draw(currentToken());
    root.dispatchEvent(new CustomEvent("bao-profile-change",{detail:now}));
  }
  root.addEventListener("storage",e=>{
    if (e.key===null) {memory.clear();updateProfile();return;}
    if (e.key?.startsWith(prefix)) {
      let id;
      try { id=decodeURIComponent(e.key.slice(prefix.length)); } catch { return; }
      memory.delete(id);
      if (id===accountId()) updateProfile();
    }
  });
  root.addEventListener("foodbuddies:accountchange",e=>{
    suppliedId=e.detail && Object.hasOwn(e.detail,"accountId") ? e.detail.accountId : root.FoodBuddiesAccount?.id;
    updateProfile();
  });
  root.addEventListener("foodbuddies:community-change",()=>{
    if (!isVisible() || (mode!=="likes" && mode!=="posts")) return;
    clearTimeout(communityTimer);communityTimer=setTimeout(refreshActivity,50);
  });
  document.addEventListener("foodbudies:languagechange",()=>{if (isVisible()) draw(currentToken());});
  root.BaoProfile=Object.freeze({render,identity,publicAuthor,applyAppearance});
  applyAppearance();root.dispatchEvent(new Event("foodbudies:profile-ready"));
})(window);

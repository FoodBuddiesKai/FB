(() => {
  'use strict';
  const dock = document.getElementById('communityDock');
  const content = document.getElementById('communityContent');
  if (!dock || !content) return;

  const topics = [['meal', '唠唠'], ['secondhand', '闲置']];
  const drafts = new Map();
  const replies = new Map();
  const questionItems = new Map();
  const questionLabels = new WeakMap();
  const marketPreviewUrls = new Set();
  const detailPhotoUrls = new Set();
  const mediaUrls = new Set();
  const pendingReplies = new Set();
  const timeFormat = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'America/Chicago', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
  });
  let topic = 'meal';
  let pane = null;
  let generation = 0;
  let original = null;
  let openRequest = 0;
  const authorRecords = new WeakMap();
  const likeRecords = new WeakMap();
  const pendingLikes = new Set();
  const activeAccount = () => window.BaoProfile?.identity?.()?.accountId || 'local-demo';
  let lastAccount = activeAccount();
  let observer, detailObserver, composerPreviewUrl;
  function releaseSelection() {
    if(composerPreviewUrl)URL.revokeObjectURL(composerPreviewUrl);
    composerPreviewUrl=null;
    clearUrls(marketPreviewUrls);
  }

  function clearUrls(urls){for(const url of urls)URL.revokeObjectURL(url);urls.clear();}

  function releaseDetailPhotos(){
    detailObserver?.disconnect();detailObserver=null;clearUrls(detailPhotoUrls);
  }
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function button(label, className, handler) {
    const node = element('button', className, label);
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  }
  function paintAuthor(node, record) {
    const profile = window.BaoProfile?.identity?.();
    const mine = record.authorId ? record.authorId === activeAccount() : record.owned === true;
    const en=window.FoodBudiesLocale?.get()==='en';
    const name = mine && profile ? profile.nickname || (en?'Me':'我') : record.author || '';
    const photo = mine && profile ? profile.avatar : record.authorAvatar;
    const initial=/^[a-z]/i.test(name)?name[0].toUpperCase():Array.from(name).at(-1) || '';
    const face = element('span','avatar',initial);
    face.setAttribute('aria-hidden','true');
    if (typeof photo === 'string' && /^(?:data:image\/(?:png|jpeg|webp|avif|gif);base64,|https:\/\/)/i.test(photo)) {
      const image = element('img');
      image.alt=''; image.src=photo; face.replaceChildren(image);
      image.addEventListener('error',()=>{face.textContent=initial;},{once:true});
    }
    node.replaceChildren(face,element('b','',name));
  }
  function authorNode(record) {
    const node=element('span','community-identity');
    node.setAttribute('translate','no');
    authorRecords.set(node,record);
    paintAuthor(node,record);
    return node;
  }
  function paintHeart(control, record) {
    likeRecords.set(control,record.id);
    const liked=record.liked===true;
    control.setAttribute('aria-pressed',String(liked));
    control.setAttribute('aria-label',liked?'取消点赞':'点赞');
    const heart=element('span','community-heart',liked?'♥':'♡');
    heart.setAttribute('aria-hidden','true');
    control.replaceChildren(heart);
    if(record.likeCount>0)control.append(element('span','community-like-count',String(record.likeCount)));
  }
  function syncHearts(record) {
    for(const control of content.querySelectorAll('.community-like')){
      if(likeRecords.get(control)===record.id)paintHeart(control,record);
    }
  }
  function postActions(p, post, commentToggle) {
    const row=element('div','community-post-actions');
    if(typeof p.store.setLike==='function'){
      const control=button('','community-like',async()=>{
        if(pendingLikes.has(post.id))return;
        pendingLikes.add(post.id);
        control.setAttribute('aria-busy','true');
        try {
          const updated=await p.store.setLike(post.id,control.getAttribute('aria-pressed')!=='true');
          if(current(p))syncHearts(updated);
        } catch(error){
          if(current(p))p.status.textContent=error.message || '点赞未保存，请重试';
        } finally{
          pendingLikes.delete(post.id);control.removeAttribute('aria-busy');
        }
      });
      paintHeart(control,post); row.append(control);
    }
    row.append(commentToggle);return row;
  }
  function backToProfile() {
    original=null;
    document.getElementById('settingsTab')?.click();
  }
  function statusNode() {
    const status = element('p', 'community-status');
    status.setAttribute('role', 'status');
    return status;
  }
  function products() { return window.PoolCatalog?.products || []; }
  function currentContext() { return {topic, runDay: dock.dataset.runDay, runId: dock.dataset.run}; }
  function contextKey(ctx) { return ctx.topic === 'meal' ? ctx.runId + '/' + ctx.runDay : 'secondhand'; }
  function current(p) { return pane === p && dock.open; }
  function draftFor(key) {
    if (!drafts.has(key)) drafts.set(key, {open:false, text:'', price:'', media:null, productId:'', pending:false});
    return drafts.get(key);
  }
  function releaseMedia() {
    if (observer) { observer.disconnect(); observer=null; }
    content.querySelectorAll('video').forEach(video => video.pause());
    for (const url of mediaUrls) URL.revokeObjectURL(url);
    mediaUrls.clear();
  }
  function dispose() {
    generation++;
    removeQuick(pane);
    if (pane?.marketBar) {
      pane.marketBar.closest('.app-frame')?.classList.remove('market-active');
      pane.marketBar.remove();
    }
    pane = null;
    releaseDetailPhotos();
    releaseSelection();
    releaseMedia();
    content.replaceChildren();
  }
  function loadMedia(p, post, box, sequence) {
    const active = () => current(p) && sequence === generation && box.isConnected;
    p.store.readMedia(post.id).then(blob => {
      if (!active()) return;
      if (!blob) { box.textContent = '附件暂不可用'; return; }
      const video = post.mediaType.startsWith('video/');
      const url = URL.createObjectURL(blob);
      mediaUrls.add(url);
      const visual = element(video ? 'video' : 'img', 'community-media');
      if (video) {
        visual.controls = true;
        visual.playsInline = true;
        visual.preload = 'metadata';
        visual.setAttribute('aria-label', '帖子视频');
      } else {
        visual.alt = '饭搭子分享的图片';
        visual.decoding = 'async';
      }
      visual.addEventListener('error', () => {
        if (active()) box.replaceChildren(element('p', 'community-status', '这台设备暂时无法显示此附件'));
        URL.revokeObjectURL(url);
        mediaUrls.delete(url);
      }, {once:true});
      visual.src = url;
      box.replaceChildren(visual);
    }).catch(() => { if (active()) box.textContent = '附件暂不可用'; });
  }
  function setDisabled(form, value) {
    for (const control of form.elements) control.disabled = value;
  }
  function commentForm(p, post, host, toggle) {
    const form = element('form', 'community-comment-form');
    form.setAttribute('aria-label', '发表评论');
    const text = element('input', 'community-input');
    text.type = 'text'; text.placeholder = '写评论'; text.required = true;
    text.setAttribute('aria-label', '评论内容');
    text.maxLength = p.store.limits.commentChars;
    text.value = replies.get(post.id) || '';
    text.addEventListener('input', () => replies.set(post.id, text.value));
    const send = element('button', 'community-send', '发送');
    send.type = 'submit';
    const feedback = statusNode();
    const selected=questionItems.get(post.id);
    if(selected){
      const about=element('div','market-comment-target');
      about.append(element('span','','关于 '+questionName(post,selected)),button('取消关联','community-quiet',()=>{
        questionItems.delete(post.id);about.remove();text.focus();
      }));form.append(about);
    }
    form.append(text, send, feedback);
    host.append(form);
    if (pendingReplies.has(post.id)) setDisabled(form, true);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const message = text.value.trim();
      if (!message || pendingReplies.has(post.id)) return;
      pendingReplies.add(post.id);
      setDisabled(form, true);
      try {
        const item=questionItems.get(post.id);
        if(item)await p.store.addComment(post.id,message,item.id);
        else await p.store.addComment(post.id,message);
        if(activeAccount()===p.account){replies.delete(post.id);questionItems.delete(post.id);}
        if (current(p) && host.isConnected) {
          post.commentCount++;
          toggle.textContent = '评论 ' + post.commentCount;
          await showComments(p, post, host, toggle);
          host.querySelector('input')?.focus();
        }
      } catch (error) { feedback.textContent = error.message || '评论未保存，请重试'; }
      finally {
        pendingReplies.delete(post.id);
        if (current(p)) content.querySelectorAll('.community-comment-form').forEach(f => {
          if (f.closest('[data-post]')?.dataset.post === String(post.id)) setDisabled(f, false);
        });
      }
    });
  }
  async function showComments(p, post, host, toggle) {
    const request = (host.commentRequest || 0) + 1;
    host.commentRequest = request;
    host.replaceChildren(element('p', 'community-meta', '读取评论…'));
    try {
      const comments = await p.store.listComments(post.id);
      if (!current(p) || !host.isConnected || host.hidden || host.commentRequest !== request) return;
      host.replaceChildren();
      if (comments.length) {
        const list = element('ul', 'community-comments');
        for (const comment of comments) {
          const row = element('li');
          if (comment.author) row.append(authorNode(comment),document.createTextNode(' '));
          if(comment.itemName)row.append(element('span','market-comment-item',questionName(post,{id:comment.itemId,name:comment.itemName})+' · '));
          row.append(document.createTextNode(comment.text));
          list.append(row);
        }
        host.append(list);
      }
      post.commentCount = comments.length;
      toggle.textContent = comments.length ? '评论 ' + comments.length : '评论';
      commentForm(p, post, host, toggle);
    } catch (error) { if (current(p) && host.commentRequest === request) host.replaceChildren(element('p', 'community-status', error.message || '评论暂时无法读取')); }
  }
  function marketPrice(cents){
    return '$'+(cents/100).toFixed(2).replace(/\.00$/,'');
  }
  function questionName(post,item) {
    if(!post.items)return item.name;
    let labels=questionLabels.get(post.items);
    if(!labels){
      const counts=new Map();
      for(const row of post.items)counts.set(row.name,(counts.get(row.name)||0)+1);
      labels=new Map(post.items.map((row,index)=>[row.id,counts.get(row.name)>1?row.name+'（第 '+(index+1)+' 件）':row.name]));
      questionLabels.set(post.items,labels);
    }
    return labels.get(item.id)||item.name;
  }
  function marketPreview(p,post){
    const preview=element('div','market-preview');
    for(const item of post.items.slice(0,2)){
      const row=element('div','market-preview-item');
      row.append(element('b','',item.name),element('strong','community-price',marketPrice(item.priceCents)));
      preview.append(row);
    }
    const open=button('查看清单 · '+post.items.length+' 件','market-open',()=>openMarketDetail(p,post,open));
    preview.append(open);return preview;
  }
  function openMarketDetail(p,post,backTo){
    releaseDetailPhotos();
    const detail=p.detail;
    const scroller=document.getElementById('appScroll');
    const returnScroll=scroller?.scrollTop||0;
    detail.dataset.post=post.id;detail.hidden=false;
    p.feed.hidden=true;p.write.hidden=true;
    const photoTasks=new WeakMap();
    if('IntersectionObserver' in window){
      detailObserver=new IntersectionObserver((entries,watcher)=>{
        for(const entry of entries){
          if(!entry.isIntersecting)continue;
          watcher.unobserve(entry.target);
          photoTasks.get(entry.target)?.();
        }
      },{root:scroller,rootMargin:'180px 0px'});
    }
    const close=button(p.original?'返回个人设置':'返回闲置',p.original?'market-back community-profile-back':'market-back',()=>{
      if(p.original){backToProfile();return;}
      releaseDetailPhotos();detail.replaceChildren();detail.hidden=true;delete detail.dataset.post;
      p.feed.hidden=false;p.write.hidden=false;
      if(backTo?.isConnected)backTo.focus({preventScroll:true});
      if(scroller)scroller.scrollTop=returnScroll;
    });
    const header=element('div','market-detail-top');
    const title=element('h3','','闲置清单 · '+post.items.length+' 件');title.tabIndex=-1;
    header.append(close,title);detail.replaceChildren(header);
    if(post.author)detail.append(authorNode(post));
    const comments=element('div','community-thread');
    comments.hidden=true;
    const toggle=button(post.commentCount?'评论 '+post.commentCount:'评论','community-comments-toggle',()=>{
      comments.hidden=!comments.hidden;toggle.setAttribute('aria-expanded',String(!comments.hidden));
      if(!comments.hidden)showComments(p,post,comments,toggle);
    });
    toggle.setAttribute('aria-expanded','false');
    for(const item of post.items){
      const card=element('article','market-detail-item');
      card.dataset.itemId=item.id;
      const heading=element('div','market-preview-item');
      heading.append(element('h4','',item.name),element('strong','community-price',marketPrice(item.priceCents)));
      card.append(heading);
      if(item.hasPhoto){
        const photo=element('div','market-detail-photo');
        photo.setAttribute('aria-busy','true');card.append(photo);
        const active=()=>current(p) && detail.dataset.post===post.id && photo.isConnected;
        const failed=()=>{
          if(active()){photo.removeAttribute('aria-busy');photo.textContent='照片暂时无法显示';}
        };
        const load=()=>p.store.readItemPhoto(post.id,item.id).then(blob=>{
          if(!active())return;if(!blob){failed();return;}
          const src=URL.createObjectURL(blob);detailPhotoUrls.add(src);
          const img=element('img');img.alt=item.name+'的照片';img.decoding='async';img.loading='lazy';
          img.addEventListener('error',failed,{once:true});img.src=src;
          photo.removeAttribute('aria-busy');photo.replaceChildren(img);
        }).catch(failed);
        if(detailObserver){photoTasks.set(photo,load);detailObserver.observe(photo);}
        else{load();}
      }
      const ask=button('问这件','market-ask',async()=>{
        if(pendingReplies.has(post.id))return;
        questionItems.set(post.id,{id:item.id,name:item.name});
        comments.hidden=false;toggle.setAttribute('aria-expanded','true');
        await showComments(p,post,comments,toggle);
        comments.querySelector('input')?.focus();
      });
      ask.setAttribute('aria-label','问这件：'+questionName(post,item));card.append(ask);detail.append(card);
    }
    detail.append(postActions(p,post,toggle),comments);
    if(p.original)toggle.click();
    if(scroller)scroller.scrollTop=0;
    title.focus({preventScroll:true});
  }

  function postCard(p, post, sequence) {
    const article = element('article', 'community-post');
    article.dataset.post = post.id;
    const metadata = element('div', 'community-post-meta');
    if (post.author) metadata.append(authorNode(post));
    const date = new Date(post.createdAt);
    if (Number.isFinite(date.getTime())) {
      const time = element('time', 'community-meta', post.sample ? '示例' : timeFormat.format(date));
      time.dateTime = date.toISOString(); metadata.append(time);
    }
    if (post.priceCents != null) metadata.append(element('strong', 'community-price', '$' + (post.priceCents / 100).toFixed(2)));
    article.append(metadata);
    if(post.topic==='secondhand' && Array.isArray(post.items) && post.items.length)article.append(marketPreview(p,post));
    if (post.text) article.append(element('p', 'community-post-text', post.text));
    if(post.sampleDishImage){
      const picture=element('img','community-sample-image');
      picture.src=products().find(x=>x.id===post.productId)?.image||'';
      picture.alt='Pub Buffet 定制盒饭示意';article.append(picture);
    }
    if (post.mediaType) {
      const box = element('div', 'community-media-box');
      article.append(box);
      if (observer) {
        p.mediaTasks.set(box, () => loadMedia(p, post, box, sequence));
        observer.observe(box);
      } else { loadMedia(p, post, box, sequence); }
    }
    const product = products().find(item => item.id === post.productId);
    if (product) {
      const link = button(product.name+'　$'+(product.cents/100).toFixed(2)+' ›', 'community-dish', () => {
        if (!window.FoodBuddiesMenu?.reveal(product.id)) p.status.textContent = '本趟暂无这道菜';
      });
      link.setAttribute('aria-label', '在菜单中查看 ' + product.name);
      article.append(link);
    }
    const comments = element('div', 'community-thread');
    comments.hidden = true;
    const toggle = button(post.commentCount ? '评论 ' + post.commentCount : '评论', 'community-comments-toggle', () => {
      comments.hidden = !comments.hidden;
      toggle.setAttribute('aria-expanded', String(!comments.hidden));
      if (!comments.hidden) showComments(p, post, comments, toggle);
    });
    toggle.setAttribute('aria-expanded', 'false');
    article.append(postActions(p,post,toggle), comments);
    return article;
  }
  function paintFeed(p, posts) {
    releaseMedia();
    p.mediaTasks = new WeakMap();
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            p.mediaTasks.get(entry.target)?.();
            observer.unobserve(entry.target);
          }
        }
      }, {rootMargin:'160px'});
    }
    const sequence = ++generation;
    p.feed.replaceChildren();
    if (!posts.length) {
      p.feed.append(element('p', 'community-empty', p.ctx.topic === 'meal' ? '这趟还没有讨论' : '还没有二手帖子'));
      return;
    }
    function next(start) {
      const batch = posts.slice(start, start + 5);
      p.feed.append(...batch.map(post => postCard(p, post, sequence)));
      if (start + batch.length < posts.length) {
        const more = button('展开更多', 'community-more', () => { more.remove(); next(start + batch.length); });
        p.feed.append(more);
      }
    }
    next(0);
  }
  async function refresh(p) {
    const version = ++p.version;
    try {
      const posts = await p.store.listPosts(p.ctx);
      if (current(p) && version === p.version) paintFeed(p, posts);
    } catch (error) {
      if (!current(p) || version !== p.version) return;
      p.feed.replaceChildren(element('p', 'community-status', error.message || '暂时无法打开社区'), button('重试','community-more', () => refresh(p)));
    }
  }
  function newMarketItem() {
    return {id:crypto.randomUUID(), name:'', price:'', photo:null};
  }
  function parseMarketPrice(raw) {
    const match=/^(?:(\d{1,6})(?:\.(\d{0,2}))?|\.(\d{1,2}))$/.exec(raw.trim());
    return match ? Number(match[1] || 0)*100+Number((match[2] || match[3] || '').padEnd(2,'0')) : null;
  }
  function prepareMarketComposer(p, focus) {
    const draft=draftFor(p.key);
    if(!draft.items?.length)draft.items=[newMarketItem()];
    const form=element('form','community-compose market-compose');
    form.noValidate=true;
    form.setAttribute('aria-label','发布闲置清单');
    const list=element('div','market-edit-list');
    const feedback=statusNode();
    feedback.classList.add('compose-error');
    const types=p.store.imageAccept.split(',').map(s=>s.trim());
    function photoError(file) {
      if(!types.includes(file.type))return '请选择支持的照片格式';
      if(!file.size)return '这张照片为空，请重新选择';
      if(file.size>p.store.limits.imageBytes)return '每张照片最多 '+Math.floor(p.store.limits.imageBytes/1048576)+' MB';
      return '';
    }
    function photoPicker(label, className, multiple, onPick) {
      const wrap=element('label','market-picker');
      const input=element('input',className);
      input.type='file';input.multiple=multiple;input.accept=p.store.imageAccept;
      input.setAttribute('aria-label',label);
      const caption=element('span','',label);
      wrap.append(input,caption);
      input.addEventListener('change',()=>{
        const photos=Array.from(input.files || []);
        input.value='';
        if(!photos.length)return;
        const invalid=photos.find(file=>photoError(file));
        if(invalid){feedback.textContent=photoError(invalid);return;}
        feedback.textContent='';onPick(photos);
      });
      return wrap;
    }
    function inputField(label, css, value, onInput) {
      const wrapper=element('label','market-field',label);
      const input=element('input','community-input '+css);
      input.type='text';input.required=true;input.value=value;
      input.addEventListener('input',()=>{
        onInput(input.value);input.removeAttribute('aria-invalid');
        feedback.textContent='';
      });
      wrapper.append(input);return {wrapper,input};
    }
    function renderRows(focusId, selector='.market-name') {
      releaseSelection();
      const fragment=document.createDocumentFragment();
      for (const [index,item] of draft.items.entries()) {
        const row=element('fieldset','market-edit-row');
        row.dataset.itemId=item.id;row.append(element('legend','visually-hidden','第 '+(index+1)+' 件物品'));
        const rowError=element('p','community-status market-row-error');
        rowError.id='market-error-'+item.id;
        const fields=element('div','market-edit-fields');
        const name=inputField('物品名称','market-name',item.name,value=>item.name=value);
        name.input.placeholder='例如台灯';name.input.maxLength=p.store.limits.itemNameChars;
        const price=inputField('价格 $','market-price',item.price,value=>item.price=value);
        price.input.inputMode='decimal';price.input.placeholder='0.00';
        name.input.setAttribute('aria-describedby',rowError.id);
        price.input.setAttribute('aria-describedby',rowError.id);
        fields.addEventListener('input',()=>{rowError.textContent='';});
        fields.append(name.wrapper,price.wrapper);row.append(fields,rowError);
        const tools=element('div','market-edit-tools');
        if(item.photo){
          const preview=element('img','market-edit-photo');
          const url=URL.createObjectURL(item.photo);marketPreviewUrls.add(url);
          preview.loading='lazy';preview.decoding='async';preview.src=url;preview.alt=(item.name||'物品')+'的待发照片';row.append(preview);
        }
        tools.append(photoPicker(item.photo?'换照片':'加照片','market-photo-input',false,([file])=>{
          item.photo=file;renderRows(item.id,'.market-photo-input');
        }));
        if(item.photo)tools.append(button('移除照片','community-quiet market-photo-remove',()=>{
          item.photo=null;renderRows(item.id,'.market-photo-input');
        }));
        if(index>0)tools.append(button('上移','community-quiet market-move-up',()=>{
          [draft.items[index-1],draft.items[index]]=[draft.items[index],draft.items[index-1]];
          renderRows(item.id);
        }));
        if(draft.items.length>1)tools.append(button('删除','community-quiet market-remove-row',()=>{
          draft.items.splice(index,1);renderRows(draft.items[Math.min(index,draft.items.length-1)].id);
        }));
        row.append(tools);fragment.append(row);
      }
      list.replaceChildren(fragment);
      if(focusId)list.querySelector('[data-item-id="'+focusId+'"] '+selector)?.focus();
    }
    const add=button('＋ 添加物品','market-add-row',()=>{
      const item=newMarketItem();draft.items.push(item);renderRows(item.id);
    });
    const bulk=photoPicker('相册多选','market-bulk-photos',true,photos=>{
      const empty=draft.items.filter(item=>!item.photo);
      let first;
      photos.forEach((photo,index)=>{
        const item=empty[index] || newMarketItem();
        if(!empty[index])draft.items.push(item);
        item.photo=photo;if(!first)first=item.id;
      });
      renderRows(first);
    });
    const addTools=element('div','market-add-tools');addTools.append(add,bulk);
    const cancel=button('取消','community-quiet',()=>cancelComposer(p,draft));
    const publish=element('button','community-submit','发布');publish.type='submit';
    const actions=element('div','community-form-actions');actions.append(cancel,publish);
    form.append(element('h3','compose-heading','发闲置'),list,addTools,feedback,actions);
    p.composer.replaceChildren(form);p.feed.hidden=true;p.write.hidden=true;
    renderRows(focus && draft.items[0].id);
    if(draft.pending)setDisabled(form,true);
    form.addEventListener('submit',event=>{
      event.preventDefault();if(draft.pending)return;
      const items=[];
      for (const [index,item] of draft.items.entries()){
        const name=item.name.trim(), priceCents=parseMarketPrice(item.price);
        const badName=!name || name.length>p.store.limits.itemNameChars;
        if(badName || priceCents===null){
          feedback.textContent='第 '+(index+1)+' 件：'+(badName?'请填写物品名称':'请填写 0 至 999999.99 美元的价格，最多两位小数');
          const field=list.querySelector('[data-item-id="'+item.id+'"] '+(badName?'.market-name':'.market-price'));
          field.closest('fieldset').querySelector('.market-row-error').textContent=badName?'请填写物品名称':'请输入有效价格（如 0 或 8.50）';
          field.setAttribute('aria-invalid','true');field.focus();return;
        }
        items.push({id:item.id,name,priceCents,photo:item.photo});
      }
      publishPost(p,draft,form,feedback,{...p.ctx,items});
    });
  }

  function removeQuick(p) {
    if (!p?.quick) return;
    p.dropQuickTools?.();p.dropQuickTools=null;
    p.quick.remove();
    p.quick = null;
    p.quickField = null;
    document.querySelector('.app-frame')?.classList.remove('chat-quick-active');
    releaseSelection();
  }

  function showQuick(p) {
    if (p.ctx.topic !== 'meal' || !current(p)) return;
    removeQuick(p);
    const draft = draftFor(p.key);
    const form = element('form', 'chat-quick-compose');
    form.setAttribute('aria-label', '发到唠唠');
    const input = element('textarea', 'chat-quick-input');
    input.rows = 1;
    input.enterKeyHint = 'send';
    input.placeholder = '说点什么…';
    input.setAttribute('aria-label','唠唠消息');
    input.maxLength = p.store.limits.postChars;
    input.value = draft.text;
    const symbols = {
      voice: '<circle cx="12" cy="12" r="9.5"/><path d="M7.8 10v4m2.8-6.3v8.6m2.8-6.8v5m2.8-4v3"/>',
      keyboard: '<rect x="2.4" y="5.1" width="19.2" height="13.8" rx="3"/><path d="M6.5 9.5h.1m3.5 0h.1m3.5 0h.1m3.5 0h.1M7.7 14.2h8.6"/>',
      emoji: '<circle cx="12" cy="12" r="9.5"/><path d="M7.8 13.7a4.7 4.7 0 0 0 8.4 0M8.6 9.4h.1m6.6 0h.1"/>',
      camera: '<path d="M7.2 6.7 9 4.3h6l1.8 2.4h3.1a1.5 1.5 0 0 1 1.6 1.5v9.7a1.7 1.7 0 0 1-1.7 1.7H4.2a1.7 1.7 0 0 1-1.7-1.7V8.2a1.5 1.5 0 0 1 1.6-1.5Z"/><circle cx="12" cy="13" r="3.5"/>'
    };
    function draw(control, name) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
      svg.innerHTML=symbols[name];control.replaceChildren(svg);
    }
    function tool(name, caption, action, glyph) {
      const control=button('', 'chat-quick-tool chat-quick-'+name, action);
      control.setAttribute('aria-label',caption);draw(control,glyph || name);return control;
    }
    const line = element('div','chat-quick-line');
    const field = element('div','chat-quick-field');
    const send = element('button', 'chat-quick-send','↑');
    send.type = 'submit';send.setAttribute('aria-label','发送');
    const hold = element('button','chat-quick-hold','按住转文字');
    hold.type='button';hold.hidden=true;
    const mode=tool('mode','切换到语音输入',()=>setVoice(!voice),'voice');
    const emoji=tool('emoji','表情',()=>toggleTray('emoji'));
    const camera=tool('camera','相机',()=>toggleTray('camera'));
    const emojiTray=element('div','chat-quick-tray chat-emoji-tray');
    const cameraTray=element('div','chat-quick-tray chat-camera-tray');
    emojiTray.id='quick-emoji-tray';cameraTray.id='quick-camera-tray';
    emoji.setAttribute('aria-controls',emojiTray.id);camera.setAttribute('aria-controls',cameraTray.id);
    const feedback = statusNode();feedback.classList.add('compose-error');
    feedback.textContent = draft.error || '';
    const preview = element('div','chat-quick-preview');
    const note = element('p','chat-quick-product');
    let voice=false, openTray='';
    const speech=window.FoodBudiesSpeech.bind(hold,{
      enabled:()=>voice&&!draft.pending&&current(p),
      listening(listening){
        hold.textContent=listening?'松开转文字':'按住转文字';
        hold.setAttribute('aria-pressed',String(listening));
      },
      commit(text){setVoice(false);insertText(text);},
      fallback(){setVoice(false);feedback.textContent='请用键盘上的麦克风听写。';}
    });
    let resizeFrame=0, previousWidth=0;
    function fitInput(){
      resizeFrame=0;
      if(input.hidden||!input.isConnected)return;
      const style=getComputedStyle(input);
      const border=parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth);
      const maxHeight=44+2*parseFloat(style.lineHeight);
      const previousScroll=input.scrollTop;
      input.style.height='44px';
      input.style.height=Math.min(maxHeight,Math.max(44,Math.ceil(input.scrollHeight+border)))+'px';
      input.scrollTop=previousScroll;
    }
    function queueFit(){
      if(!resizeFrame)resizeFrame=requestAnimationFrame(fitInput);
    }
    const sizeObserver=new ResizeObserver(entries=>{
      const width=entries[0].contentRect.width;
      if(previousWidth!==width){previousWidth=width;queueFit();}
    });
    sizeObserver.observe(field);
    document.addEventListener('foodbudies:languagechange',queueFit);
    p.dropQuickTools=()=>{
      speech.dispose();
      sizeObserver.disconnect();cancelAnimationFrame(resizeFrame);
      document.removeEventListener('foodbudies:languagechange',queueFit);
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('keydown',onEscape);
    };
    function setVoice(next) {
      setTray('');
      speech.cancel();
      feedback.textContent=draft.error||'';
      voice=next && window.FoodBudiesSpeech.supported();
      input.hidden=voice;hold.hidden=!voice;queueFit();
      mode.setAttribute('aria-label',voice?'切换到键盘输入':'切换到语音输入');
      draw(mode,voice?'keyboard':'voice');
      if(next && !voice)feedback.textContent='请用键盘上的麦克风听写。';
      (voice?hold:input).focus({preventScroll:true});
    }
    function insertText(text){
      const start=input.selectionStart,end=input.selectionEnd;
      if(input.value.length-end+start+text.length>input.maxLength){
        feedback.textContent='字数已达上限';input.focus({preventScroll:true});return;
      }
      input.setRangeText(text,start,end,'end');
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.focus({preventScroll:true});
    }
    for (const symbol of ['😊','❤️','👍','🍚','🎉','👋']) {
      const choice=button(symbol,'chat-quick-choice',()=>{setVoice(false);insertText(symbol);});
      choice.dataset.chatEmoji=symbol;
      emojiTray.append(choice);
    }
    function photoOption(caption, cls, inputClass, capture) {
      const option=element('label','chat-photo-option '+cls,caption);
      const picker=element('input',inputClass);
      picker.type='file';
      picker.accept=capture?(p.store.imageAccept || 'image/*'):(p.store.accept || 'image/*,video/*');
      picker.setAttribute('aria-label',caption);
      if(capture)picker.setAttribute('capture','environment');
      picker.addEventListener('change',selectMedia);
      picker.addEventListener('cancel',()=>{setTray('');camera.focus({preventScroll:true});});
      option.append(picker);return option;
    }
    cameraTray.append(photoOption('拍照','chat-quick-capture','chat-quick-snap',true),
      photoOption('从相册选择','chat-quick-library','chat-quick-photo',false));
    const dishSelect=element('select');
    const noDish=element('option','','关联餐品（选填）');noDish.value='';dishSelect.append(noDish);
    for(const product of products()){
      const option=element('option','',product.name);
      option.value=product.id;dishSelect.append(option);
    }
    if(dishSelect.options.length>1){
      const link=element('label','chat-photo-option chat-quick-dish','关联餐品');
      dishSelect.setAttribute('aria-label','关联餐品');
      dishSelect.value=draft.productId || '';
      dishSelect.addEventListener('change',()=>{
        draft.productId=dishSelect.value;showLinkedDish();setTray('');
        (voice?hold:input).focus({preventScroll:true});
      });
      link.append(dishSelect);cameraTray.append(link);
    }
    function setTray(which) {
      openTray=which;
      emojiTray.hidden=which!=='emoji';cameraTray.hidden=which!=='camera';
      emoji.setAttribute('aria-expanded',String(!emojiTray.hidden));
      camera.setAttribute('aria-expanded',String(!cameraTray.hidden));
    }
    function toggleTray(which){
      speech.cancel();setTray(which===openTray?'':which);
      if(openTray)(openTray==='emoji'?emojiTray.querySelector('button'):cameraTray.querySelector('input')).focus({preventScroll:true});
    }
    function outside(event){if(!form.contains(event.target))setTray('');}
    function onEscape(event){
      if(event.key==='Escape'&&openTray){
        event.preventDefault();const opener=openTray==='emoji'?emoji:camera;
        setTray('');opener.focus({preventScroll:true});
      }
    }
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',onEscape);
    setTray('');
    field.append(input, hold, send);line.append(mode,field,emoji,camera);
    form.append(preview,note,feedback,emojiTray,cameraTray,line);

    function updateSend() {
      send.hidden=!draft.text.trim()&&!draft.media;field.classList.toggle('has-draft',!send.hidden);queueFit();
    }
    function showAttachment() {
      releaseSelection();
      preview.replaceChildren();
      preview.hidden = !draft.media;
      if (!draft.media) return;
      const video = draft.media.type.startsWith('video/');
      const attachment = element(video ? 'video' : 'img');
      if (video) { attachment.controls=true; attachment.playsInline=true; attachment.preload='metadata';attachment.setAttribute('aria-label','所选视频'); }
      else attachment.alt = '所选图片';
      composerPreviewUrl = URL.createObjectURL(draft.media);
      attachment.src = composerPreviewUrl;
      const remove = button('×','chat-quick-remove', () => {
        draft.media = null; showAttachment(); updateSend(); input.focus();
      });
      remove.setAttribute('aria-label','移除附件');
      preview.append(attachment,remove);
    }

    function showLinkedDish(){
      const selected=products().find(product=>product.id===draft.productId);
      note.replaceChildren();note.hidden=!selected;
      if(!selected)return;
      const unlink=button('×','chat-quick-unlink',()=>{
        draft.productId='';dishSelect.value='';showLinkedDish();
        (voice?hold:input).focus({preventScroll:true});
      });
      unlink.setAttribute('aria-label','取消关联');
      note.append(element('span','',selected.name),unlink);
    }
    showLinkedDish();
    showAttachment();
    updateSend();
    let composing=false;
    input.addEventListener('compositionstart',()=>{ composing=true; });
    input.addEventListener('compositionend',()=>{ composing=false; draft.text=input.value; updateSend(); });
    input.addEventListener('input',()=>{
      draft.text=input.value; draft.error=''; feedback.textContent=''; updateSend();
    });
    input.addEventListener('keydown',e=>{
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing || composing || e.keyCode === 229) return;
      e.preventDefault();
      if (!send.hidden && !draft.pending) form.requestSubmit(send);
    });
    function selectMedia(event){
      const picker=event.currentTarget;setTray('');camera.focus({preventScroll:true});
      const selected = picker.files?.[0];
      picker.value = '';
      if (!selected || draft.pending) return;
      const accepted=picker.accept.split(',').map(t=>t.trim());
      const kind=selected.type.split('/')[0];
      const allowed=(kind==='image'||kind==='video') && (accepted.includes(selected.type) || accepted.includes(kind+'/*'));
      const limit=kind==='video'?p.store.limits.videoBytes:p.store.limits.imageBytes;
      if(!selected.size || !allowed || selected.size>limit){
        draft.error=!selected.size?'文件是空的，请重新选择':!allowed?'此文件格式暂不支持':
          '附件太大，最大 '+Math.floor(limit/1048576)+' MB';
        feedback.textContent=draft.error;
        return;
      }
      draft.error='';feedback.textContent='';draft.media=selected;showAttachment();updateSend();
    }
    form.addEventListener('submit',e=>{
      e.preventDefault();
      if (composing || draft.pending || (!draft.text.trim() && !draft.media)) return;
      speech.cancel();setTray('');
      publishPost(p,draft,form,feedback,{...p.ctx,text:draft.text.trim(),media:draft.media,productId:draft.productId || null});
    });
    if (draft.pending) setDisabled(form,true);
    p.quick = form; p.quickField = input;
    // A flex sibling of the feed stays on screen without obscuring the last post.
    const receipt=document.getElementById('cartBar');
    receipt.before(form);
    const frame=receipt.closest('.app-frame');
    frame.classList.add('chat-quick-active');queueFit();
  }

  function cancelComposer(p,draft){
    draft.open=false;releaseSelection();
    p.feed.hidden=false;p.composer.replaceChildren();p.write.hidden=false;
    p.write.focus({preventScroll:true});
    document.getElementById('appScroll').scrollTop=draft.listScroll||0;
  }
  async function publishPost(p,draft,form,feedback,payload){
    if(draft.pending)return;
    draft.pending=true;draft.error='';setDisabled(form,true);feedback.textContent='保存中…';
    try{
      await p.store.createPost(payload);
      drafts.delete(p.key);
      if(pane?.key===p.key && !pane.original && dock.open){
        const target=pane;
        const refocus=form.contains(document.activeElement) || target===p&&document.activeElement===document.body;
        releaseSelection();target.composer.replaceChildren();target.feed.hidden=false;
        target.status.textContent='已发布';
        if(target.ctx.topic==='meal'){
          showQuick(target);
          if(refocus)target.quickField.focus({preventScroll:true});
          const scroll=document.getElementById('appScroll');if(scroll)scroll.scrollTop=0;
        }else {
          target.write.hidden=false;target.write.focus({preventScroll:true});
          document.getElementById('appScroll').scrollTop=0;
        }
        await refresh(target);
      }
    }catch(error){
      draft.error=error.message||'未能发布，请重试';
      if(pane?.key===p.key && !pane.original && dock.open){
        const shown=pane.quick||pane.composer.querySelector('form');
        if(shown){shown.querySelector('.compose-error').textContent=draft.error;setDisabled(shown,false);}
      }
    }finally{draft.pending=false;}
  }

  function prepareComposer(p, focus) {
    if(typeof p.store.readItemPhoto==='function'){
      prepareMarketComposer(p,focus);return;
    }
    const draft = draftFor(p.key);
    releaseSelection();
    const form = element('form', 'community-compose');
    form.setAttribute('aria-label', '发布帖子');
    form.append(element('h3','compose-heading','发闲置'),element('p','community-meta','当前社区支持单件发布'));
    const text = element('textarea', 'community-input');
    text.placeholder='想转让什么？';
    text.setAttribute('aria-label', '帖子内容');
    text.maxLength = p.store.limits.postChars; text.rows = 3; text.value = draft.text;
    text.addEventListener('input', () => { draft.text = text.value; });
    form.append(text);
    const price = element('input', 'community-input');
    price.type = 'text'; price.inputMode = 'decimal'; price.placeholder = '价格 $（选填）';
    price.setAttribute('aria-label', '二手价格（美元）');
    price.value = draft.price; price.maxLength = 9;
    price.addEventListener('input', () => { draft.price = price.value; });
    form.append(price);
    const fileLabel = element('label', 'community-attachment');
    const file = element('input'); file.type = 'file'; file.accept = p.store.accept;
    file.setAttribute('aria-label', '选择图片或视频');
    fileLabel.append(file, document.createTextNode('＋ 图片或视频'));
    const selectedFile = element('div', 'community-file-selection');
    const fileName = element('span', '', draft.media?.name || '');
    const preview = element('div','attachment-preview');
    function showSelection() {
      releaseSelection();preview.replaceChildren();preview.hidden=!draft.media;
      if(!draft.media)return;
      composerPreviewUrl=URL.createObjectURL(draft.media);
      const video=draft.media.type.startsWith('video/');
      const visual=element(video?'video':'img');
      visual.src=composerPreviewUrl;
      if(video){visual.controls=true;visual.playsInline=true;visual.preload='metadata';visual.setAttribute('aria-label','所选视频');}
      else visual.alt='所选图片';
      preview.append(visual);
    }
    showSelection();
    const remove = button('移除', 'community-quiet', () => {
      draft.media = null; file.value = ''; selectedFile.hidden = true;showSelection();
    });
    selectedFile.append(fileName, remove); selectedFile.hidden = !draft.media;
    const controls = element('div', 'community-form-actions');
    const cancel = button('取消', 'community-quiet', () => {
      cancelComposer(p,draft);
    });
    const publish = element('button', 'community-submit', '发布'); publish.type = 'submit';
    controls.append(cancel, publish);
    const feedback = statusNode();feedback.classList.add("compose-error");
    file.addEventListener('change', () => {
      const pick = file.files[0];
      if (!pick) return;
      const limit = pick.type.startsWith('video/') ? p.store.limits.videoBytes : p.store.limits.imageBytes;
      if (!p.store.accept.split(',').map(type => type.trim()).includes(pick.type) || pick.size > limit || !pick.size) {
        file.value = '';
        feedback.textContent = !pick.size ? '文件是空的，请重新选择' : pick.size > limit ? '附件太大，最大 ' + Math.floor(limit / 1048576) + ' MB' : '此文件格式暂不支持';
        return;
      }
      draft.media = pick; fileName.textContent = pick.name; selectedFile.hidden = false;showSelection(); feedback.textContent = '';
    });
    form.append(fileLabel, preview, selectedFile, controls, feedback);
    p.composer.replaceChildren(form);p.feed.hidden=true; p.write.hidden = true;
    if (draft.pending) setDisabled(form, true);
    if (focus) text.focus();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (draft.pending) return;
      if (!draft.text.trim() && !draft.media) { feedback.textContent = '写点内容，或加一张图片、一段视频'; text.focus(); return; }
      const raw = draft.price.trim();
      if (raw && !/^\d{1,6}(\.\d{1,2})?$/.test(raw)) { feedback.textContent = '价格可填 0 至 999999.99 美元，最多两位小数'; return; }
      const [whole, decimals = ''] = raw.split('.');
      const priceCents = raw ? Number(whole) * 100 + Number(decimals.padEnd(2, '0')) : null;
      await publishPost(p,draft,form,feedback,{...p.ctx,text:draft.text.trim(),media:draft.media,
        priceCents,productId:null});
    });
  }
  function mount(focusTab = false) {
    dispose();
    if (!dock.open) return;
    const store = window.FoodBuddiesCommunityStore;
    if (!store) { content.append(element('p', 'community-status', '社区暂时无法打开')); return; }
    const ctx = currentContext();
    const account=activeAccount();
    const p = {store, ctx, account, key:JSON.stringify([account,contextKey(ctx)]), version:0, original};
    pane = p;
    const bar = element('div', 'community-bar');
    const filters = element('div', 'community-filters');
    filters.setAttribute('role', 'group'); filters.setAttribute('aria-label', '社区分类');
    let selected;
    for (const [id, label] of topics) {
      const filter = button(label, 'community-filter', () => { if (topic !== id || original) { original=null; topic=id; mount(true); } });
      filter.setAttribute('aria-pressed', String(id === topic));
      if (topic === id) selected = filter;
      filters.append(filter);
    }
    bar.append(filters);
    if(topic==='secondhand'){
      p.write=button('发闲置','market-post-cta community-write',()=>{
        const draft=draftFor(p.key);
        if(draft.pending)return;
        draft.listScroll=document.getElementById('appScroll').scrollTop;
        draft.open=true;p.status.textContent='';prepareComposer(p,true);
      });
      const plus=element('span','','＋');
      plus.setAttribute('aria-hidden','true');
      p.write.prepend(plus);
      p.marketBar=element('div','market-publish-bar');
      p.marketBar.append(p.write);
      const receipt=document.getElementById('cartBar');
      receipt.before(p.marketBar);
      receipt.closest('.app-frame').classList.add('market-active');
    }
    p.composer = element('div', 'community-editor');
    p.detail=element('section','market-detail');p.detail.hidden=true;
    p.feed = element('div', 'community-feed');
    p.feed.setAttribute('aria-label', '帖子列表'); p.feed.setAttribute('role', 'region');
    p.feed.append(element('p', 'community-meta', '读取中…'));
    p.status = statusNode();
    const foot = element('div', 'community-scope', store.label || '');
    content.append(bar, p.composer, p.feed, p.detail, foot, p.status);
    if(original){
      p.feed.hidden=true;
      if(p.write)p.write.hidden=true;
      if(original.topic==='secondhand' && original.items?.length){
        openMarketDetail(p,original,null);
      }else{
        const back=button('返回个人设置','market-back community-profile-back',backToProfile);
        p.detail.hidden=false;
        const article=postCard(p,original,generation);
        p.detail.replaceChildren(back,article);
        article.querySelector('.community-comments-toggle').click();
        back.focus({preventScroll:true});
      }
      const scroll=document.getElementById('appScroll');if(scroll)scroll.scrollTop=0;
      return;
    }
    if(topic==='meal')showQuick(p);
    else if(draftFor(p.key).open)prepareComposer(p,false);
    if (focusTab) selected.focus();
    refresh(p);
  }
  // Settings links may open a previous day's original. Its stable ID is read
  // independently of the active lunch run, so the basket/date never changes.
  // The desktop file wrapper owns its URL, so its inner document's hash
  // alone cannot tell whether a student navigated away while a post loaded.
  function cancelOpening(){openRequest++;}
  document.addEventListener?.('click', event=>{
    if(event.target.closest?.('[data-nav], [data-bao-action="back"], [data-bao-activity]'))cancelOpening();
  },true);
  window.addEventListener('popstate',cancelOpening);
  window.addEventListener('message',event=>{
    if(event.source===window.parent && event.data?.kind==='foodbudies-preview-history')cancelOpening();
  });
  async function openActivity(id) {
    const store=window.FoodBuddiesCommunityStore, request=++openRequest;
    if(!store?.getPost)return false;
    const account=activeAccount(), route=window.location?.hash;
    const settings=document.getElementById('profileSettings'), startedInSettings=settings && !settings.hidden;
    const post=await store.getPost(id);
    if(startedInSettings && settings.hidden)return false;
    if(!post || request!==openRequest || account!==activeAccount() || route!==window.location?.hash)return false;
    const link=document.querySelector('.page-tabs [data-nav="community"]');
    if(!link)return false;
    link.click();
    if(!dock.open)return false;
    original=post;topic=post.topic;mount();
    return true;
  }
  window.FoodBuddiesCommunity=Object.freeze({
    activity(kind){
      const store=window.FoodBuddiesCommunityStore;
      if(!store?.listActivity)return Promise.reject(new Error('社区暂时无法打开'));
      return store.listActivity(kind);
    },
    openActivity
  });
  dock.addEventListener('toggle', () => {
    if(dock.open){if(!pane || pane.original!==original)mount();}
    else{original=null;dispose();}
  });
  function refreshAuthors(){
    for(const node of content.querySelectorAll('.community-identity')){
      const record=authorRecords.get(node);if(record)paintAuthor(node,record);
    }
  }
  document.addEventListener?.('foodbudies:languagechange',refreshAuthors);
  window.addEventListener('bao-profile-change',()=>{
    const account=activeAccount();
    if(account!==lastAccount){
      lastAccount=account;openRequest++;original=null;drafts.clear();replies.clear();questionItems.clear();
      if(dock.open)mount();
    }else refreshAuthors();
  });
  let likeRead=0;
  const lastLikeRead=new Map();
  window.addEventListener('foodbuddies:community-change',async event=>{
    if(event.detail?.kind!=='like' || !pane || !pane.store.getPost)return;
    const p=pane,id=event.detail.postId;
    if(!Array.from(content.querySelectorAll('.community-like')).some(control=>likeRecords.get(control)===id))return;
    const version=++likeRead;lastLikeRead.set(id,version);
    try{
      const post=await p.store.getPost(id);
      if(post && current(p) && lastLikeRead.get(id)===version)syncHearts(post);
    }catch{/* Existing controls retain the last confirmed state. */}
    finally{if(lastLikeRead.get(id)===version)lastLikeRead.delete(id);}
  });
  dock.addEventListener('community-run-change', () => {
    if (dock.open && !original && (!pane || pane.ctx.runDay !== dock.dataset.runDay) && topic === 'meal') mount();
  });
  window.addEventListener('pagehide', dispose);
  window.addEventListener('pageshow', () => { if (dock.open && !pane) mount(); });
  if (dock.open) mount();
})();

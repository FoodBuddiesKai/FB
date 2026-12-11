"use strict";

const RUN = "umn-afternoon";
const API = "/api/runs/" + RUN;
const params = new URLSearchParams(window.FoodBuddiesStandalone?.search ?? location.search);
const demo = params.get("demo") !== "0";
window.FoodBuddiesLocalPrototype=demo;
const virtualDemo=demo && params.get("clock")!=="real";
const sampleClockKey="foodbudies.prototype.clock.v1";
let sampleClock;
function setSampleClock(day) {
  const date=PoolSchedule.forDay(day);
  sampleClock={time:date.cutoffAt-42*60000,real:Date.now()};
  try{localStorage.setItem(sampleClockKey,JSON.stringify(sampleClock));}catch{}
}
if(virtualDemo){
  try{sampleClock=JSON.parse(localStorage.getItem(sampleClockKey));}catch{}
  if(!Number.isFinite(sampleClock?.time)||!Number.isFinite(sampleClock?.real))setSampleClock(PoolSchedule.forTime().day);
}
let pinnedRun = params.has("day") ? PoolSchedule.forDay(params.get("day")) : null;
let serverClock = null;
function nowMs() {
  if(virtualDemo)return sampleClock.time+Math.max(0,Date.now()-sampleClock.real);
  return serverClock ? serverClock.timestamp + performance.now() - serverClock.reference : Date.now();
}
let run = pinnedRun || PoolSchedule.forTime(nowMs());
const storageMode = demo ? "sample" : "live-cart";
const storageKey = () => "foodbuddies.pool.v3." + storageMode + "." + run.day;
const products = PoolCatalog.products;
const stops = [
  { name: "Coffman 南门", time: "15:30–15:40" },
  { name: "7 West", time: "15:40–15:50" },
  { name: "Wahu", time: "15:50–16:00" }
];
const el = id => document.getElementById(id);
const money = cents => "$" + (cents / 100).toFixed(2);
const line = (name,value) => '<div class="modalrow"><span>'+name+'</span><b>'+value+'</b></div>';
const action = (id,label,cls="primary") => '<button type="button" class="'+cls+'" data-action="'+id+'">'+label+'</button>';
const quantitiesDefault = () => products.map((_,i) => i === 0 ? 1 : 0);
function initial() {
  return {others:demo ? 22 : 0, quantities:quantitiesDefault(), stop:0, joined:false, index:null, phase:"open", settled:null, payment:null, paymentRevision:0, wallet:{balanceCents:0,entries:[]}};
}
function restore() {
  const base = initial();
  try {
    let stored = localStorage.getItem(storageKey());
    if (!stored && run.day === "2026-12-11") stored = localStorage.getItem("foodbuddies.pool.v2." + storageMode);
    const x = JSON.parse(stored);
    if(!x || !Array.isArray(x.quantities) || x.quantities.length!==10 || x.quantities.some(v=>!Number.isInteger(v)||v<0||v>30) || !Number.isInteger(x.stop) || !stops[x.stop]) return base;
    if(!demo) return {...base, quantities:x.quantities, stop:x.stop};
    if(x.others===undefined)return {...base,quantities:x.quantities,stop:x.stop};
    if(!Number.isSafeInteger(x.others)||!Number.isSafeInteger(x.others + 1)||x.others<0 || typeof x.joined!=="boolean" || (x.joined && (!Number.isInteger(x.index)||x.index<0||x.index>x.others)) || !["open","locked","cancelled"].includes(x.phase) || (x.phase!=="open" && x.joined && !Number.isSafeInteger(x.settled?.total))) return base;
    return {...base,others:x.others,joined:x.joined,index:x.index,quantities:x.quantities,stop:x.stop,phase:x.phase,settled:x.settled};
  } catch {return base;}
}
const routeViews={"#home":"home","#order":"order","#orders":"order","#meals":"alerts","#alerts":"alerts","#community":"community","#settings":"settings","#profile":"settings"};
const initialRoute=window.FoodBuddiesStandalone?.hash ?? location.hash;
let state=restore(), view=routeViews[initialRoute] || "home", filter="all", modal="";
let draft=null, ready=demo, online=demo, syncing=false, saving=false, epoch=0, previousCatalog="", timer;
let useWallet=false, pendingOperation=null, demoSyncing=false;
function paymentQuote() {
  return FoodBuddiesDemoWallet.quote(food(),state.payment,state.wallet.balanceCents,useWallet);
}
const open=()=>state.phase==="open" && nowMs() >= run.startsAt && nowMs() < run.cutoffAt;
const canChangeQuantity=()=>ready && online && !saving && open();
const editable=()=>open() && (!state.joined || !!draft);
const present=()=>state.others + Number(state.joined);
const food=()=>products.reduce((a,p,i)=>a+p.cents*state.quantities[i],0);
const quote=()=>PoolPricing.quote({others:state.others,joined:state.joined,ownIndex:state.index,foodCents:food()});
function urlFor(isDemo,day=run.day,sharing=false) {
  const fileMode=!/^https?:$/.test(location.protocol) || !!window.FoodBuddiesStandalone ||
    ["localhost","127.0.0.1","[::1]"].includes(location.hostname);
  const u=sharing && fileMode ? new URL(window.FoodBuddiesStandalone?.shareBase || "https://foodbuddies-campus-pool-demo.browndrift16.chatgpt.site/") :
    new URL(location.href);
  u.hash="";u.search="";u.searchParams.set("run",RUN);u.searchParams.set("demo",isDemo?"1":"0");
  if(day)u.searchParams.set("day",day);
  if(isDemo && !sharing && params.get("clock")==="real")u.searchParams.set("clock","real");
  return u.href;
}
const lastOrderKey="foodbuddies.pool.last-order."+storageMode;
function rememberOrder() {
  try {
    const last=localStorage.getItem(lastOrderKey);
    if(state.joined && (!last || run.day>last))localStorage.setItem(lastOrderKey,run.day);
    if(!state.joined && last===run.day)localStorage.removeItem(lastOrderKey);
  } catch {}
}
function earlierOrderLink() {
  try {
    const day=localStorage.getItem(lastOrderKey);
    if(day && day<run.day && PoolSchedule.forDay(day))return '<p class="orderlinks"><button class="linkbtn" data-order-day="'+day+'">查看上次拼单</button></p>';
  } catch {}
  return "";
}
function save() {
  const basket=draft ? {quantities:draft.quantities,stop:draft.stop} : {quantities:state.quantities,stop:state.stop};
  // A paid enrollment, wallet and settlement live together in the account book.
  // Keep only the editable basket here so a stale tab cannot resurrect a paid seat.
  const legacy = demo && !state.payment ? {others:state.others,index:state.index,joined:state.joined,phase:state.phase,settled:state.settled} : {};
  try {localStorage.setItem(storageKey(),JSON.stringify({...legacy,...basket}));}catch {}
}
function toast(text) {
  el("toast").textContent=text;el("toast").classList.add("on");clearTimeout(timer);timer=setTimeout(()=>el("toast").classList.remove("on"),2200);
}
const stations = new Map();
const oneShotAnimations = new WeakMap();
let previousCount = null;

function playOnce(element, frames, options) {
  if (!element.animate) return;
  oneShotAnimations.get(element)?.cancel();
  oneShotAnimations.set(element, element.animate(frames, options));
}

function placeStations(flags) {
  const list = el("stations");
  for (const [people, node] of stations) {
    if (!flags.includes(people)) {
      node.remove();
      stations.delete(people);
    }
  }
  flags.forEach((people, index) => {
    let node = stations.get(people);
    if (!node) {
      node = el("stationTemplate").content.firstElementChild.cloneNode(true);
      node.dataset.people = String(people);
      node.querySelector(".station-label b").textContent = people + "人";
      node.querySelector(".station-label small").textContent = PoolPricing.deliveryLabel(people);
      list.insertBefore(node, list.children[index] || null);
      stations.set(people, node);
    }
    node.style.setProperty("--place", ((index + 0.5) * 100 / 3) + "%");
  });
}

function renderTrack(count) {
  const {flags, progress} = PoolPricing.track(ready ? count : 0);
  const changed = ready && previousCount !== null && count !== previousCount;
  const moving = changed && open() && !document.hidden &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const forward = moving && count > previousCount;
  const ride = el("ride");
  const map = el("mineMap");
  map.dataset.idle = String(ready && open());
  if (changed || !ready || previousCount === null) map.dataset.moving = String(moving);
  ride.style.setProperty("--progress", progress + "%");
  ride.setAttribute("aria-label", ready ? count + " 人已拼，10 人起送，下一面旗 " + PoolPricing.nextFlag(count) + " 人" : "人数同步中");
  placeStations(flags);
  for (const [people, station] of stations) {
    const reached = ready && people <= count;
    const crossing = forward && previousCount < people && reached;
    const delay = crossing ? Math.round(360 * (people - previousCount) / (count - previousCount)) : 0;
    station.style.setProperty("--arrival", delay + "ms");
    station.dataset.reached = String(reached);
    station.setAttribute("aria-label", people + " 人" + (people === 10 ? "起送" : "") +
      "，" + (reached ? "已达成" : "待达成") + "，" +
      (people < 10 ? "未起送" : "人均配送 " + PoolPricing.deliveryLabel(people)));
    if (crossing) {
      playOnce(station.querySelector(".flag-cloth"), [
        {transform:"scaleX(.76) skewY(7deg)"}, {transform:"scaleX(1.12) skewY(-7deg)",offset:.5}, {transform:"none"}
      ], {duration:460, delay, easing:"ease-out"});
    }
  }
  if (forward) {
    playOnce(el("minerSprite"), [
      {transform:"scale(1,1)"}, {transform:"scale(1.025,.97)",offset:.26},
      {transform:"scale(.99,1.015)",offset:.58}, {transform:"none"}
    ], {duration:630, easing:"ease-in-out"});
    playOnce(el("minerHead"), [
      {transform:"rotate(0deg)"}, {transform:"rotate(7deg)",offset:.35}, {transform:"rotate(-3deg)",offset:.68}, {transform:"rotate(0deg)"}
    ], {duration:700, easing:"ease-in-out"});
  }
  previousCount = ready ? count : null;
}
const minerButton = el("minerButton");
const minerTip = el("minerTip");
let tipFrame = 0;
let followUntil = 0;

function placeMinerTip() {
  const sprite = el("traveler").getBoundingClientRect();
  const card = minerTip.parentElement.getBoundingClientRect();
  const anchor = sprite.left - card.left + sprite.width * .74;
  // Measure the clock text, not its full-width heading or flex row.
  const range = document.createRange();
  const clock = ["cutoffLabel", "cutoffPrefix", "cutoffClock"].map(id => {
    range.selectNodeContents(el(id));
    return range.getBoundingClientRect();
  });
  const clockRight = Math.max(...clock.map(rect => rect.right)) - card.left + 4;
  const clockBottom = Math.max(...clock.map(rect => rect.bottom)) - card.top + 4;
  const cardRight = minerTip.parentElement.clientWidth - 4;
  const beside = sprite.right - card.left + 7;
  const useSide = beside < clockRight && cardRight - beside >= 165;
  const room = cardRight - (useSide ? beside : clockRight);
  minerTip.classList.toggle("miner-tip-tight", !useSide && room < 153);
  minerTip.classList.toggle("miner-tip-side", useSide);
  minerTip.style.setProperty("--tip-room", Math.max(96, room) + "px");
  const left = useSide ? beside : Math.max(clockRight, Math.min(anchor - 14, cardRight - minerTip.offsetWidth));
  const top = useSide ? Math.max(clockBottom, sprite.top - card.top - minerTip.offsetHeight * .6)
    : sprite.top - card.top - minerTip.offsetHeight - 7;
  minerTip.style.left = left + "px";
  minerTip.style.top = top + "px";
  const tail = useSide ? sprite.top - card.top + sprite.height * .18 - top : anchor - left;
  const edgeLength = useSide ? minerTip.offsetHeight : minerTip.offsetWidth;
  minerTip.style.setProperty("--tail", Math.max(8, Math.min(edgeLength - 10, tail)) + "px");
}

function positionMinerTip(follow = false) {
  if (minerTip.hidden) return;
  if (follow) followUntil = performance.now() + 520;
  if (tipFrame) return;
  function update(time) {
    tipFrame = 0;
    if (minerTip.hidden) return;
    placeMinerTip();
    if (time < followUntil) tipFrame = requestAnimationFrame(update);
  }
  placeMinerTip();
  tipFrame = requestAnimationFrame(update);
}

const minerChat = el("minerChat");
const minerText = el("minerTipText");
const minerHero = minerTip.parentElement;
const minerJournal = [];
let journalDay = run.day;
let renderedJournal = "";
let minerMode = "closed";
let nudgeHideTimer;
let nudgeIndex = 0;
const minerHeldPointers = new Set();
const minerIdle = FoodBudiesMinerChat.idleSchedule(canNudgeMiner, index => {nudgeIndex = index;setMinerMode("nudge");});

function minerContext() {
  const language = document.documentElement.lang === "en" ? "en" : "zh";
  const pastCutoff = nowMs() >= run.cutoffAt;
  let phase = state.phase;
  if (!ready || !online || phase === "closing" || (phase === "open" && pastCutoff)) phase = "sync";
  else if (nowMs() < run.startsAt) phase = "upcoming";
  return {language, phase, pastCutoff, feeText:PoolPricing.minerMessage(present(), phase, language)};
}

function refreshMinerTip(moving) {
  const ctx = minerContext(), en = ctx.language === "en";
  minerButton.setAttribute("aria-label", en ? "DaDa, show group size and delivery cost" : "搭搭，查看拼餐人数和配送费");
  if (journalDay !== run.day) {
    journalDay = run.day;minerJournal.length = 0;el("minerQuestion").value = "";el("minerChatSend").disabled = true;
  }
  if (minerMode === "closed") return;
  if (minerMode === "chat") {renderMinerConversation(ctx);return;}
  if (minerMode === "nudge") {
    el("minerNudge").textContent = nudgeIndex === 1 ? (en ? "Chat with DaDa?" : "和搭搭聊聊？")
      : (en ? "Ask DaDa about delivery." : "想知道配送费？问搭搭。");
    el("minerNudgeClose").setAttribute("aria-label",en ? "Dismiss" : "收起");
  } else {
    const display = !en && ctx.phase === "open"
      ? ctx.feeText.replace("！现在", "！\n现在").replace("/人，再搭", "/人，\n再搭").replace("！再搭", "！\n再搭")
      : ctx.feeText;
    if (minerText.textContent !== display) minerText.textContent = display;
    el("minerAskLabel").textContent = en ? "Ask ›" : "问一句 ›";
  }
  positionMinerTip(moving);
}

function canNudgeMiner() {
  if (minerMode !== "closed" || document.hidden || !ready || !online || saving || modal || draft || minerHeldPointers.size) return false;
  const busy = 'dialog[open], [aria-modal="true"], #receiptDetails[open], .chat-quick-hold[aria-pressed="true"], .chat-quick-compose [aria-expanded="true"], form.community-compose, .community-comment-form, .meal-photo-dialog';
  if (document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')) return false;
  return !Array.from(document.querySelectorAll(busy)).some(node => node.getClientRects().length);
}
function scheduleMiner() {
  if (document.hidden || minerMode !== "closed") minerIdle.stop();
  else minerIdle.restart();
}
function fadeMinerNudge() {
  clearTimeout(nudgeHideTimer);
  if (minerMode === "nudge") nudgeHideTimer = setTimeout(() => {
    if (!minerTip.contains(document.activeElement)) setMinerMode("closed");
  }, 5000);
}
function setMinerMode(next) {
  clearTimeout(nudgeHideTimer);
  minerMode = next;
  const bubble = next === "price" || next === "nudge";
  minerHero.dataset.minerState = next;
  minerHero.classList.toggle("miner-tip-open", bubble);
  minerButton.setAttribute("aria-expanded", String(next !== "closed"));
  minerButton.setAttribute("aria-controls", next === "chat" ? "minerChat" : "minerTip");
  minerTip.hidden = !bubble;
  el("minerAsk").hidden = next !== "price";
  el("minerNudge").hidden = next !== "nudge";
  el("minerNudgeClose").hidden = next !== "nudge";
  minerChat.hidden = next !== "chat";
  scheduleMiner();
  if(next === "nudge") fadeMinerNudge();
  refreshMinerTip(true);
  if(next === "chat") el("minerChatClose").focus({preventScroll:true});
}
minerButton.addEventListener("click", () => {
  if (minerMode === "nudge") setMinerMode("chat");
  else setMinerMode(minerMode === "closed" ? "price" : "closed");
});
el("minerAsk").addEventListener("click", () => setMinerMode("chat"));
el("minerNudge").addEventListener("click", () => setMinerMode("chat"));
for(const name of ["minerChatClose","minerNudgeClose"]) el(name).addEventListener("click",()=>{setMinerMode("closed");minerButton.focus({preventScroll:true});});
function outsideMiner(target) {
  return !minerButton.contains(target) && !minerTip.contains(target) && !minerChat.contains(target) && !el("fb-language").contains(target);
}
document.addEventListener("pointerdown", event => {
  minerHeldPointers.add(event.pointerId);
  if (minerMode !== "closed" && outsideMiner(event.target)) setMinerMode("closed");
  scheduleMiner();
}, true);
for (const eventName of ["pointerup","pointercancel"]) window.addEventListener(eventName, event => {
  minerHeldPointers.delete(event.pointerId);scheduleMiner();
}, true);
window.addEventListener("blur",()=>minerHeldPointers.clear());
document.addEventListener("focusin", event => {
  if (minerMode !== "closed" && outsideMiner(event.target)) setMinerMode("closed");
  scheduleMiner();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && minerMode !== "closed") {setMinerMode("closed");minerButton.focus({preventScroll:true});}
  scheduleMiner();
});
for (const name of ["scroll","input"]) document.addEventListener(name, () => {
  if (minerMode === "nudge") setMinerMode("closed");
  scheduleMiner();
}, {capture:true,passive:true});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {minerHeldPointers.clear();if (minerMode === "nudge") setMinerMode("closed");}
  scheduleMiner();
});
window.addEventListener("pagehide", () => {if (minerMode === "nudge") setMinerMode("closed");minerIdle.stop();});
window.addEventListener("pageshow", scheduleMiner);
document.addEventListener("foodbudies:languagechange", () => refreshMinerTip(false));
window.addEventListener("resize", () => positionMinerTip());
if (window.ResizeObserver) new ResizeObserver(() => positionMinerTip()).observe(el("mineMap"));
scheduleMiner();

const minerTopics = {zh:{fee:"配送费",cutoff:"几点截单",refund:"差额退到哪"},en:{fee:"Delivery fee",cutoff:"Cutoff time",refund:"Refunds"}};
function renderMinerConversation(ctx) {
  const en = ctx.language === "en", labels = minerTopics[ctx.language];
  el("minerChatTitle").textContent = en ? "Ask DaDa" : "问搭搭";
  el("minerChatClose").setAttribute("aria-label",en ? "Close" : "关闭");
  const input = el("minerQuestion");input.placeholder = en ? "Ask a question…" : "问一句…";
  input.setAttribute("aria-label",el("minerChatTitle").textContent);
  el("minerChatSend").setAttribute("aria-label",en ? "Send" : "发送");
  for(const chip of minerChat.querySelectorAll("[data-miner-topic]")) chip.textContent = labels[chip.dataset.minerTopic];
  const list = el("minerThread");
  const messages = minerJournal.map(entry => [entry.question || labels[entry.topic],FoodBudiesMinerChat.reply(entry.topic,ctx)]);
  const key = JSON.stringify(messages);
  if (renderedJournal === key) return;
  renderedJournal = key;list.hidden = !messages.length;
  const fragment = document.createDocumentFragment();
  for (const [index,[question,answer]] of messages.entries()) {
    const q = document.createElement("p");q.className = "miner-question";q.textContent = question;
    const a = document.createElement("p");a.className = "miner-answer";a.textContent = answer;
    if (index === messages.length - 1) a.id = "minerAnswer";
    fragment.append(q,a);
  }
  list.replaceChildren(fragment);
  list.scrollTop = list.scrollHeight;
}
function askMiner(topic, question = "") {
  if (minerJournal.length >= 6) minerJournal.shift();
  minerJournal.push({topic,question});
  renderMinerConversation(minerContext());
}
for(const chip of minerChat.querySelectorAll("[data-miner-topic]")) chip.addEventListener("click",()=>askMiner(chip.dataset.minerTopic));
el("minerQuestion").addEventListener("input",event=>{el("minerChatSend").disabled = !event.target.value.trim();});
let minerComposing = false;
el("minerQuestion").addEventListener("compositionstart",()=>{minerComposing = true;});
el("minerQuestion").addEventListener("compositionend",()=>{minerComposing = false;});
el("minerChatForm").addEventListener("submit",event=>{
  event.preventDefault();
  const input = el("minerQuestion"), question = input.value.trim();
  if (!question || minerComposing) return;
  askMiner(FoodBudiesMinerChat.topic(question),question);
  input.value = "";el("minerChatSend").disabled = true;
});

function hero() {
  el("modeText").textContent=demo ? "演示设置" : "试用设置";
  const moved = previousCount !== present();
  renderTrack(present());
  refreshMinerTip(moved);
  el("heroInvite").disabled=!open()||!ready||(!demo&&!online);
}
function inMyMeals(target) { return target==="alerts" || target==="order" || target==="settings"; }
let profileMounted=false;
function updateProfile() {
  const page=el("profileSettings");
  page.hidden=view!=="settings";
  if(page.hidden){profileMounted=false;return;}
  if(!profileMounted && window.BaoProfile?.render){
    profileMounted=true;
    window.BaoProfile.render(page);
  }
}
function updateReminderHall() {
  window.FoodBuddiesReminderHall?.update({element:el("reminderHall"),active:view==="alerts",demo,campus:"umn",runId:RUN,day:run.day,now:nowMs});
}
function render() {
  hero();
  el("mineMap").dataset.large=String(present()>=10000);
  el("home").hidden=view!=="home";el("myMeals").hidden=!inMyMeals(view);
  el("reminderHall").hidden=view!=="alerts";el("order").hidden=view!=="order";
  updateReminderHall();updateProfile();
  const community=el("communityDock");community.hidden=view!=="community";
  if(community.open!==!community.hidden)community.open=!community.hidden;
  el("cartBar").hidden=view!=="home";
  document.querySelectorAll("[data-nav]").forEach(b=>{const active=b.dataset.nav==="meals"?inMyMeals(view):b.dataset.nav===view;b.classList.toggle("active",active);if(active)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
  const menuEditable=canChangeQuantity();
  const key=JSON.stringify([state.quantities,menuEditable,filter]);
  if(previousCatalog!==key){PoolCatalog.render(el("catalog"),{quantities:state.quantities,editable:menuEditable,filter});previousCatalog=key;}
  const stop=stops[state.stop], q=quote(), closed=state.phase!=="open";
  const payment=state.payment, available=ready && online && (closed ? state.joined : food()>0);
  el("stopText").textContent=stop.name;el("stopTime").textContent=stop.time+"（示例）";
  el("stopBtn").hidden=!editable();
  el("cartLines").innerHTML=products.map((p,i)=>state.quantities[i] ? '<div><span>'+p.name+'</span><span>×'+state.quantities[i]+'</span></div>':"").join("") || "<small>尚未选餐</small>";
  let label=q.underMin?"成团时最多":"预计合计", total=q.total, fee=q.fee;
  if(closed){
    const settled=payment?.status==="settled";
    label=settled?"结算合计":payment?.status==="cancelled"?"未成团 · 应付":state.joined?"未预付":"已截单";
    fee=settled?payment.finalFeeCents:0;
    total=settled?payment.foodCents+fee:0;
  }
  el("foodPrice").textContent=money(payment?.status==="cancelled"?0:food());
  el("feePrice").textContent=available && (!closed || payment)? money(fee):"—";
  el("feeLabel").textContent=closed?"实际配送":q.underMin?"配送最多":"预计配送";
  const isPrepaid=payment?.status==="prepaid";
  const showPrepayInfo=ready && online && !closed && !isPrepaid && nowMs()>=run.startsAt;
  el("prepayInfo").hidden=!showPrepayInfo;
  el("totalLabel").hidden=showPrepayInfo;
  el("totalLabel").textContent=ready && online ? label:"等待同步";
  el("totalPrice").textContent=available && (!closed || payment)?money(total):"—";
  if(!closed && ready && online){
    el("totalLabel").textContent=isPrepaid?(draft?"修改后":"已预付"):(nowMs()<run.startsAt?"未开放":"");
    el("totalPrice").textContent=money(food()?food()+500:0);
    el("feeLabel").textContent="预付配送";el("feePrice").textContent=money(food()?500:0);
  }
  const cta=el("homeCta");
  cta.textContent=draft?"确认修改":state.joined && (closed || payment?.status==="prepaid")?"查看拼单":closed?"已截单":!food()?"先选餐品":"去预付";
  cta.disabled=saving||(!available&&!state.joined);
  if(view==="order") renderOrder();
}
function productRows(){return products.map((p,i)=>state.quantities[i]?line(p.name+" × "+state.quantities[i],money(p.cents*state.quantities[i])):"").join("");}

let lastLedgerContent="";
function renderWallet() {
  const wallet=ready && online ? state.wallet : null;
  el("walletBalance").textContent=wallet?money(wallet.balanceCents):"—";
  const labels={prepay:"拼餐抵扣",edit:"修改拼单",withdraw:"退出退还",settled:"配送退差",cancelled:"未成团退还"};
  const entries=(wallet?.entries||[]).filter(e=>e.deltaCents && Object.hasOwn(labels,e.kind) && /^\d{4}-\d{2}-\d{2}$/.test(e.day))
    .sort((a,b)=>b.createdAt-a.createdAt);
  const empty=wallet?"暂无余额变动":ready && !online?"等待重新连接":"余额同步中";
  const content=entries.length?'<ul>'+entries.map(e=>'<li><span><time datetime="'+e.day+'">'+e.day.replaceAll("-","/")+'</time> · <span>'+labels[e.kind]+'</span></span><b>'+
    (e.deltaCents>0?"+":"−")+money(Math.abs(e.deltaCents))+'</b></li>').join("")+'</ul>':'<p class="ledger-empty">'+empty+'</p>';
  if(content!==lastLedgerContent){el("walletEntries").innerHTML=content;lastLedgerContent=content;}
}
function refundRows(walletCents, externalCents) {
  return (walletCents?line("退回饭搭子余额",money(walletCents)):"")+
    (externalCents?line("退回原支付方式（模拟）",money(externalCents)):"");
}
function renderOrder() {
  renderWallet();
  const box=el("orderReceipt");
  const top='<div class="intro order-intro"><h2>本趟拼单</h2>'+action("demo",demo?"人数演示":"实时测试","mode-pill")+'</div>';
  if(!ready || (state.joined && !open() && !state.settled)){
    box.innerHTML=top+'<div class="ordercard"><h2>正在核对拼单</h2></div>';return;
  }
  const p=state.payment;
  if(!state.joined){
    const withdrawn=p?.status==="withdrawn";
    const receipt=withdrawn?'<div class="modalgroup">'+line("已退预付款",money(p.prepaidCents))+refundRows(p.creditCents,p.externalRefundCents)+'</div>':"";
    box.innerHTML=top+'<div class="ordercard"><h2>'+(withdrawn?"已退出本趟":"还没有拼单")+'</h2>'+receipt+action("home","去看菜单")+earlierOrderLink()+'</div>';return;
  }
  const s=open()?quote():state.settled;
  const paid=p?.status==="prepaid", settled=p?.status==="settled", cancelled=state.phase==="cancelled";
  const title=cancelled?"本趟未成团":settled?"已成团 · 已结算":paid?"已预付，等待截单":open()?"本趟尚未预付":"本趟已截单";
  const heading='<div class="orderhead"><h2>'+title+'</h2><span>'+s.n+' 人 · 含你</span></div>';
  let receipt="";
  if(cancelled && p?.status==="cancelled"){
    receipt=line("结算合计","$0.00")+line("已退预付款",money(p.prepaidCents))+refundRows(p.creditCents,p.externalRefundCents);
  } else if(settled) {
    receipt=line("实际配送",money(p.finalFeeCents))+line("结算合计",money(p.foodCents+p.finalFeeCents))+
      line("已模拟预付",money(p.prepaidCents))+line(p.creditCents?"配送差额已入余额":"配送差额",money(p.creditCents));
  } else if(paid) {
    receipt=line("已模拟预付",money(p.prepaidCents))+
      (s.underMin?line("成团时配送最多","$5.00"):line("预计配送",money(s.fee))+line("预计退入余额",money(500-s.fee)));
  } else {
    receipt=line("已预付","$0.00");
  }
  let controls=action("home","返回菜单","secondarybtn");
  if(open()){
    controls=(paid?action("share","邀请饭搭子"):action("prepay","去预付"))+'<div class="orderlinks">'+
      action("edit","改餐品或取餐点","linkbtn")+action("leave","退出本趟","linkbtn")+'</div>';
  }
  box.innerHTML=top+'<div class="ordercard">'+heading+'<p class="mutedlabel">'+stops[state.stop].name+" · "+stops[state.stop].time+'（示例）</p>'+
    '<div class="modalgroup">'+productRows()+receipt+'</div>'+controls+'</div>';
}
function checkoutBody(q) {
  const bill=paymentQuote(), editing=state.payment?.status==="prepaid";
  const available=state.wallet?.balanceCents||0;
  const hasCredit=available>0 && bill.deltaCents>0;
  let changes="";
  if(editing) {
    changes+=line("原已预付",money(bill.previousCents));
    if(bill.deltaCents<0)changes+=refundRows(bill.refundWalletCents,bill.refundExternalCents);
  }
  const toggle=hasCredit?'<label class="wallet-switch"><input id="useWallet" type="checkbox"'+(useWallet?' checked':'')+'>'+
    '<span>用饭搭子余额抵扣</span><b>可用 '+money(available)+'</b></label>':"";
  const funding=bill.walletCents?line("余额抵扣","−"+money(bill.walletCents))+line("其他方式（模拟）",money(bill.externalCents)):"";
  const amount=editing?Math.abs(bill.deltaCents):bill.targetCents;
  const caption=editing?(bill.deltaCents<0?"本次退还":"本次补付"):"本次预付";
  const submit=!editing || bill.deltaCents>0?"确认模拟付款":bill.deltaCents<0?"确认修改并退款":"保存修改";
  const projection=q.underMin?"满 10 人起送。":"按 "+q.n+" 人预计，配送 "+money(q.fee)+"，可退 "+money(500-q.fee)+"。";
  return '<div class="modalgroup checkout-items">'+productRows()+line('取餐点 '+action("checkoutstops","更换","textaction"),stops[state.stop].name)+
    line("预付配送","$5.00")+changes+'</div><div class="payment-summary"><span>'+caption+'</span><strong>'+money(amount)+'</strong></div>'+
    toggle+(funding?'<div class="payment-funding">'+funding+'</div>':"")+
    '<p class="modalnote payment-note">'+projection+'截单成团后，配送差额自动退入饭搭子余额。未成团原路全退。</p>'+
    action("confirm",submit)+'<p class="hint">模拟支付，不会实际扣款</p><p class="modal-submit-error" id="submitError" role="status"></p>';
}
function beginEdit(){if(state.joined && !draft)draft={quantities:[...state.quantities],stop:state.stop};}
function discard(){if(draft){state.quantities=draft.quantities;state.stop=draft.stop;draft=null;}}
let suspendedEdit=null;
const tabScroll={home:0,community:0,alerts:0,order:0,settings:0};
function showView(v, historyMode="replace"){
  if(v==="meals")v="alerts";
  if(!Object.hasOwn(tabScroll,v))return;
  const pane=el("appScroll");
  tabScroll[view]=pane.scrollTop;
  if(inMyMeals(v) && !inMyMeals(view) && draft){
    suspendedEdit={quantities:[...state.quantities],stop:state.stop,revision:state.paymentRevision,day:run.day};
    discard();
  }else if(!inMyMeals(v) && inMyMeals(view) && suspendedEdit){
    if(state.joined && open() && suspendedEdit.revision===state.paymentRevision && suspendedEdit.day===run.day){
      beginEdit();state.quantities=suspendedEdit.quantities;state.stop=suspendedEdit.stop;
    }
    suspendedEdit=null;
  }
  view=v;
  const route=v==="alerts"?"#meals":"#"+v;
  if(historyMode!=="none" && !window.FoodBuddiesStandalone?.onNavigate?.(route,historyMode) && location.hash!==route){
    try {
      if(historyMode==="push")history.pushState(null,"",route);
      else history.replaceState(null,"",route);
    }catch{}
  }
  el("receiptDetails").open=false;
  render();pane.scrollTop=v==="order"?0:tabScroll[v] || 0;
}
function restoreRoute(hash) {
  const next=routeViews[hash] || (hash===""?"home":null);
  if(next && next!==view){
    closeModal();showView(next,"none");
  }
}
window.addEventListener("hashchange",()=>restoreRoute(location.hash));
window.addEventListener("popstate",()=>restoreRoute(location.hash));
window.addEventListener("message",event=>{
  if(window.FoodBuddiesStandalone && window.parent!==window && event.source===window.parent && event.data?.kind==="foodbudies-preview-history"){
    restoreRoute(event.data.hash);
  }
});
function closeModal(){if(el("dialog").open)el("dialog").close();modal="";}
function openModal(name){
  const dialog=el("dialog"),body=el("modalbody"),q=quote();modal=name;
  const titles={pricing:"预付怎么算",share:"邀请饭搭子",stops:"选校园取餐点",checkout:state.payment?.status==="prepaid"?"修改拼单":"确认预付",demo:demo?"试演人数变化":"实时联调班次",leave:"退出本趟？",reset:"重置人数演示？",cutoff:"模拟截单？"};
  dialog.dataset.sheet=name;
  const title=el("dialogTitle");
  if(name==="pricing")title.tabIndex=-1;else title.removeAttribute("tabindex");
  title.textContent=titles[name];
  if(name==="pricing"){
    body.replaceChildren(el("prepayRules").content.cloneNode(true));
  } else if(name==="share"){
    const intro=(demo ? "（演示）" : "（测试班次）")+run.day.slice(5).replace("-","/")+" 一起拼餐？已有 "+present()+" 人平摊 $50 配送，明州时间上午 9 点截单。";
    PoolShare.render({runUrl:urlFor(demo,run.day,true),inviteText:intro});
    if(demo){const note=document.createElement("p");note.className="hint";note.textContent="演示邀请 · 本机拼单不会同步";body.append(note);}
  } else if(name==="stops"){
    body.innerHTML='<p class="sub">三个站点共享同一趟车。时段为示例。</p>'+stops.map((s,i)=>'<button class="choice '+(state.stop===i?'chosen':'')+'" data-stop="'+i+'"><span><b>'+s.name+'</b><small>'+s.time+'</small></span><b>'+(state.stop===i?'✓':'')+'</b></button>').join("");
  } else if(name==="checkout"){
    body.innerHTML=checkoutBody(q);
  } else if(name==="demo"){
    const modeLink=(!/^https?:$/.test(location.protocol)||location.hostname==="localhost"||location.hostname==="127.0.0.1"||window.FoodBuddiesStandalone)?'':'<a class="secondarybtn" href="'+urlFor(!demo,pinnedRun?.day||null)+'">'+(demo?"进入实时测试班次":"看 22 人拼单演示")+'</a>';
    if(demo){
      body.innerHTML='<p class="sub">本机演示 · 不会扣款或发出订单</p><div class="modalgroup">'+line("已确认",'<span id="demoPeople" aria-live="polite">'+present()+' 人</span>')+line("当前状态",open()?"拼单中":state.phase==="locked"?"已截单":"未成团")+'</div>'+(open()?'<div class="simbuttons">'+[1,5,-1,-5].map(n=>'<button data-people="'+n+'">'+(n>0?"+":"−")+Math.abs(n)+' 人</button>').join("")+'</div>':"")+'<div class="dialogfoot">'+(open()?action("cutoff","模拟截单","secondarybtn"):"")+(virtualDemo?action("nextday","下一天 08:18","secondarybtn"):"")+action("reset","重置示例","secondarybtn")+modeLink+'</div>';
    } else {
      body.innerHTML='<p>同一趟的确认人数在页面打开时每 3 秒更新。同一账号跨设备仍只算一人。</p><p class="modalnote">打开链接即可查看班次，登录后可确认加入。当前为测试班次，不会送餐或扣款。</p><div class="dialogfoot">'+modeLink+action("close","回到班次","secondarybtn")+'</div>';
    }
  } else if(name==="leave"){
    const p=state.payment;
    const refunds=p?.status==="prepaid"?'<div class="modalgroup">'+line("全额退还",money(p.prepaidCents))+refundRows(p.walletUsedCents,p.externalPaidCents)+'</div>':"";
    body.innerHTML=refunds+'<div class="dialogfoot">'+action("close","继续拼")+action("confirmleave","确认退出","secondarybtn")+'</div><p id="submitError" class="modal-submit-error" role="status"></p>';
  } else if(name==="reset"){
    body.innerHTML='<p class="modalnote">将清除本设备所有演示拼单、余额和明细，回到 22 人示例。</p>'+action("confirmreset","重置演示");
  } else if(name==="cutoff"){
    body.innerHTML='<p class="modalnote">当前 '+present()+' 人。'+(present()>=10?"按最终人数结算，配送差额退入每位已预付饭搭子的余额。":"不足 10 人，模拟预付款原路全退。")+'</p>'+action("confirmcutoff","确认模拟截单");
  }
  if(!dialog.open)dialog.showModal();
  if(name==="pricing")title.focus({preventScroll:true});
}
const communityDock=el("communityDock");
communityDock.dataset.runDay=run.day;
let lastSnapshot="";
function selectRun(next) {
  discard();
  closeModal();
  run=next;
  communityDock.dataset.runDay=run.day;
  communityDock.dispatchEvent(new Event("community-run-change"));
  state=restore();
  useWallet=false;pendingOperation=null;
  if(demo)loadDemo();
  ready=demo;
  online=demo;
  previousCount=null;
  lastSnapshot="";
  epoch++;
}
function syncDemoSnapshot(snapshot) {
  const seat=snapshot.seat;
  state.wallet=snapshot.wallet;
  if(!seat) return;
  const changed=state.paymentRevision!==seat.paymentRevision;
  if(changed || seat.phase!=="open") discard();
  if(seat.joined && !draft){state.quantities=[...seat.quantities];state.stop=seat.stop;}
  state.others=seat.others;state.joined=seat.joined;state.index=seat.index;
  state.phase=seat.phase;state.settled=seat.settled;
  state.paymentRevision=seat.paymentRevision;state.payment=seat.payment;
}
function demoOperation(operation) {
  const day=run.day;
  return FoodBuddiesDemoWallet.run(day,run.cutoffAt,{...state,quantities:[...state.quantities]},food(),nowMs,operation)
    .then(snapshot=>{if(run.day===day)syncDemoSnapshot(snapshot);});
}
function loadDemo() {
  try {syncDemoSnapshot(FoodBuddiesDemoWallet.preview(run.day));}
  catch {online=false;}
}
async function settleDemo(force=false) {
  if(demoSyncing || saving)return;
  demoSyncing=true;
  try {
    const currentDue=nowMs()>=run.cutoffAt && state.phase==="open";
    if(force || currentDue) discard();
    await demoOperation(force || currentDue ? {kind:"close"} : {});
    if(force || currentDue){save();closeModal();}
    rememberOrder();render();
    if(modal==="checkout")openModal("checkout");
  } catch {toast("未能保存模拟结算，请刷新重试");}
  finally {demoSyncing=false;}
}
function renderClock(t) {
  const isPast=pinnedRun && t>=run.nextDayAt;
  const closed=t>=run.cutoffAt || state.phase!=="open";
  const early=t<run.startsAt;
  const label=isPast || early ? run.day.slice(5).replace("-","/")+" · 上午 9 点截单" : "上午 9 点截单";
  const seconds=Math.max(0,Math.ceil((run.cutoffAt-t)/1000));
  const digits=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,"0")).join(":");
  const countdown=!early&&!closed&&ready&&online;
  const display=early?"未开放":closed?"已截单":!ready&&syncing?"同步中…":!online?"连接中断":!ready?"同步中…":digits;
  el("cutoffPrefix").hidden=!countdown;
  const clockName=countdown?"距离截单":display;
  if(el("cutoffClock").dataset.clockName!==clockName){
    el("cutoffClock").dataset.clockName=clockName;el("cutoffClock").setAttribute("aria-label",clockName);
  }
  if(el("cutoffClock").textContent!==display) el("cutoffClock").textContent=display;
  if(el("cutoffLabel").textContent!==label) el("cutoffLabel").textContent=label;
}
function tickClock() {
  const t=nowMs();
  let changed=false;
  if(!pinnedRun && (t>=run.nextDayAt || t<run.startsAt)){
    selectRun(PoolSchedule.forTime(t));
    changed=true;
  }
  if(t>=run.cutoffAt && state.phase==="open"){
    discard();
    if(demo) settleDemo();
    else {state.phase="closing";ready=false;}
    closeModal();
    changed=true;
  }
  renderClock(t);
  if(changed){render();if(demo)refreshDemoBook();else refresh();}
  return changed;
}
function syncClock(snapshot) {
  if (!Number.isFinite(snapshot.serverNow)) throw new Error("invalid server time");
  const timestamp=serverClock ? Math.max(nowMs(),snapshot.serverNow) : snapshot.serverNow;
  serverClock={timestamp,reference:performance.now()};
}
function signature(snapshot) {
  const {serverNow,...data}=snapshot;
  return JSON.stringify(data);
}
function applySnapshot(snapshot){
  const period=PoolSchedule.forDay(snapshot.day);
  if(!period || period.cutoffAt!==snapshot.cutoffAt || (pinnedRun && pinnedRun.day!==period.day) ||
     !Number.isSafeInteger(snapshot.count)||snapshot.count<0||typeof snapshot.joined!=="boolean" ||
     !["open","locked","cancelled"].includes(snapshot.phase)) throw new Error("invalid snapshot");
  if(run.day!==period.day) selectRun(period);
  const closing=snapshot.phase!=="open";
  if(closing) discard();
  const formerlyJoined=state.joined;
  if (draft && state.paymentRevision!==(snapshot.paymentRevision ?? 0)) discard();
  state.wallet=snapshot.wallet || {balanceCents:0,entries:[]};
  state.payment=snapshot.payment || null;
  state.paymentRevision=snapshot.paymentRevision ?? 0;
  state.joined=snapshot.joined;state.index=snapshot.index;state.others=snapshot.count-Number(snapshot.joined);
  if(snapshot.joined && (!draft || !formerlyJoined)){state.quantities=[...snapshot.quantities];state.stop=snapshot.stop;}
  if(!snapshot.joined && formerlyJoined) draft=null;
  state.phase=snapshot.phase;
  state.settled=closing && state.joined ? PoolPricing.locked({others:state.others,ownIndex:state.index,foodCents:food()}) : null;
  if(closing && ["checkout","leave","stops","share"].includes(modal))closeModal();
  rememberOrder();
  ready=true;online=true;
}
async function refresh(){
  if(demo||syncing||saving||document.hidden)return;
  syncing=true;const version=epoch;
  try {
    const response=await fetch(pinnedRun ? API+"?day="+pinnedRun.day : API,{cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(7500)});
    if(!response.ok)throw new Error("unavailable");
    const snap=await response.json();
    if(version!==epoch||saving)return;
    syncClock(snap);
    const key=signature(snap);
    if(key!==lastSnapshot||!online||!ready){
      const wasJoined=state.joined;applySnapshot(snap);lastSnapshot=key;render();
      if(modal==="checkout" && ((!wasJoined && state.joined) || (state.joined && !draft && state.payment?.status==="prepaid"))){closeModal();showView("order");}
      else if(modal==="checkout" && editable())openModal("checkout");
    }
    tickClock();
  }catch{if(version===epoch){online=false;render();}}
  finally{syncing=false;}
}
function authorizedPayment(leaving) {
  const q=paymentQuote();
  const terms={mode:"test",revision:state.paymentRevision,useBalance:!leaving && useWallet,maxExternalCents:leaving ? 0 : q.externalCents};
  const intent=JSON.stringify([run.day,leaving,state.quantities,state.stop,terms]);
  if(pendingOperation?.intent!==intent)pendingOperation={intent,id:crypto.randomUUID()};
  return {...terms,operationId:pendingOperation.id};
}
async function commit(leaving){
  if(saving||!ready||!online||!open()||(leaving?!state.joined:(!editable()||!food())))return;
  const requestedDay=run.day, payment=authorizedPayment(leaving);
  saving=true;epoch++;render();
  const submit=el("modalbody").querySelector('[data-action="'+(leaving?"confirmleave":"confirm")+'"]');
  if(submit)submit.disabled=true;
  try {
    if(demo){
      await demoOperation({kind:leaving?"leave":"pay",...payment});
      if(run.day!==requestedDay)return;
      draft=null;
    }else{
      const body=leaving ? {payment} : {quantities:state.quantities,stop:state.stop,payment};
      const response=await fetch(API+"?day="+requestedDay,{method:leaving?"DELETE":"PUT",credentials:"same-origin",cache:"no-store",
        headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
      if(run.day!==requestedDay)return;
      if(response.status===409){const error=await response.json();throw new Error(error.error||"payment_changed");}
      if(!response.ok)throw new Error(response.status===401?"请先登录再确认拼单。":"未能确认结果，请重试。");
      const snapshot=await response.json();
      if(run.day!==requestedDay)return;
      syncClock(snapshot);draft=null;applySnapshot(snapshot);lastSnapshot=signature(snapshot);
    }
    useWallet=false;pendingOperation=null;
    rememberOrder();save();closeModal();showView(leaving?"home":"order");
    if(leaving)toast("你已退出本趟");
  }catch(err){
    if(run.day!==requestedDay)return;
    if(err.message==="cutoff_reached" || err.message==="payment_changed"){
      pendingOperation=null;useWallet=false;discard();closeModal();
      if(demo)loadDemo();
      toast(err.message==="cutoff_reached"?"本趟已截单":"金额已更新，请重新确认");
    }else{
      const status=el("submitError");
      if(status)status.textContent=err.name==="TimeoutError"?"网络超时，正在复核结果。":err.message;
    }
  }finally{
    saving=false;if(submit)submit.disabled=false;
    render();tickClock();if(!demo)refresh();
  }
}
async function changePeople(n){
  if(!demo||!open()||saving)return;
  saving=true;
  try {
    await demoOperation({kind:"people",delta:n});save();
    if(modal==="demo" && el("demoPeople"))el("demoPeople").textContent=present()+" 人";
  }
  catch(err){toast(err.message==="cutoff_reached"?"本趟已截单":"未能保存人数");}
  finally{saving=false;render();tickClock();}
}
async function resetDemo() {
  if(!demo || saving)return;
  saving=true;
  try {
    await FoodBuddiesDemoWallet.reset();
    draft=null;state=initial();useWallet=false;pendingOperation=null;suspendedEdit=null;
    if(virtualDemo)setSampleClock(run.day);
    save();closeModal();showView("home");
  }catch{toast("未能重置演示");}
  finally{saving=false;render();tickClock();}
}
let chooseStopFromCheckout=false;
function handleAction(id){
  switch(id){
    case "close": closeModal();break;
    case "pricing":
      if(!el("prepayInfo").hidden){
        el("prepayInfo").focus({preventScroll:true});
        openModal("pricing");
      }
      break;
    case "home":closeModal();showView("home");break;
    case "edit":if(state.joined&&canChangeQuantity()){beginEdit();showView("home");}break;
    case "prepay":case "checkout":
      if(ready&&online&&food()&&open() && (!state.joined || draft || !state.payment)){
        if(state.joined&&!state.payment)beginEdit();
        useWallet=false;openModal("checkout");
      }else if(state.joined)showView("order");
      break;
    case "confirm":commit(false);break;
    case "confirmleave":commit(true);break;
    case "confirmcutoff":
      if(!demo||!open())return;
      settleDemo(true).then(()=>showView(state.joined?"order":"home"));break;
    case "confirmreset":
      resetDemo();break;
    case "nextday":if(demo&&virtualDemo&&!saving){
      pinnedRun=null;
      setSampleClock(PoolSchedule.forTime(run.nextDayAt+3600000).day);
      tickClock();refreshDemoBook();closeModal();showView("home");
    }break;
    case "share":if(ready&&online&&open())openModal("share");break;
    case "leave":if(state.joined&&open())openModal("leave");break;
    case "stops":case "checkoutstops":if(editable()){chooseStopFromCheckout=id==="checkoutstops";openModal("stops");}break;
    case "demo":openModal(id);break;
    case "cutoff":case "reset":if(demo)openModal(id);break;
  }
}
document.addEventListener("change",e=>{
  if(e.target.id!=="useWallet"||saving||modal!=="checkout")return;
  useWallet=e.target.checked;openModal("checkout");
  el("useWallet")?.focus();
});
document.addEventListener("click",e=>{
  const t=e.target.closest("button");if(!t||t.disabled||saving)return;
  if(tickClock())return;
  if(t.dataset.orderDay){
    const previous=PoolSchedule.forDay(t.dataset.orderDay);
    if(previous){pinnedRun=previous;selectRun(previous);tickClock();if(!demo)refresh();showView("order");}
    return;
  }
  const destination=t.dataset.nav;
  if(destination){
    if(destination==="home" && pinnedRun && pinnedRun.day<PoolSchedule.forTime(nowMs()).day){
      pinnedRun=null;selectRun(PoolSchedule.forTime(nowMs()));tickClock();if(!demo)refresh();
    }
    showView(destination,"push");
    return;
  }
  if(t.dataset.filter){filter=t.dataset.filter;render();if(e.detail===0)el("catalog").querySelector('[data-filter="'+filter+'"]').focus();return;}
  if("qty" in t.dataset){
    if(!canChangeQuantity())return;
    const i=Number(t.dataset.qty), delta=Number(t.dataset.delta);
    if(!Number.isInteger(i)||!products[i]||(delta!==1&&delta!==-1))return;
    const amount=state.quantities[i]+delta;
    if(amount<0||amount>30)return;
    beginEdit();
    state.quantities[i]=amount;
    save();render();
    if(e.detail===0){
      const selector='button[data-qty="'+i+'"]', catalog=el("catalog");
      const control=catalog.querySelector(selector+'[data-delta="'+delta+'"]:not(:disabled)')||catalog.querySelector(selector+':not(:disabled)');
      control?.focus();
    }
    return;
  }
  if("stop" in t.dataset&&editable()){state.stop=Number(t.dataset.stop);save();closeModal();render();if(chooseStopFromCheckout){chooseStopFromCheckout=false;openModal("checkout");}return;}
  if("people" in t.dataset){changePeople(Number(t.dataset.people));return;}
  if(t.dataset.action)handleAction(t.dataset.action);
});
el("dialog").addEventListener("cancel",event=>{if(saving)event.preventDefault();});
el("dialog").addEventListener("click",e=>{const d=el("dialog");if(e.target!==d||saving)return;const b=d.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closeModal();});
el("dialog").addEventListener("close",()=>{if(!el("dialog").open)modal="";});
function refreshDemoBook(){
  if(!demo||saving)return;
  try {
    if(FoodBuddiesDemoWallet.hasOverdue(nowMs()))settleDemo();
  }catch{online=false;render();}
}
if(demo){
  loadDemo();rememberOrder();refreshDemoBook();
  window.addEventListener("storage",event=>{
    if(event.key!==FoodBuddiesDemoWallet.key && event.key!==null)return;
    if(!event.newValue){draft=null;state=restore();useWallet=false;pendingOperation=null;closeModal();}
    loadDemo();rememberOrder();render();
    if(modal==="checkout") {
      if(!open()||(state.joined&&!draft&&state.payment?.status==="prepaid"))closeModal();
      else openModal("checkout");
    }
  });
}
if(!tickClock())render();
setInterval(()=>{if(!document.hidden)tickClock();},1000);
function resume(){if(!document.hidden){tickClock();if(demo)refreshDemoBook();else refresh();}}
document.addEventListener("visibilitychange",resume);
window.addEventListener("pageshow",resume);
if(!demo){refresh();setInterval(refresh,3000);window.addEventListener("online",resume);}

// Let a meal post point back to its dish without changing the basket or a pending edit.
window.FoodBuddiesMenu = {
  reveal(productId) {
    const product = products.find(item => item.id === productId);
    if (!product) return false;
    if(view!=="home")showView("home");
    if (filter !== "all" && filter !== product.category) {
      filter = product.category;
      render();
    }
    const card = el("dish-" + product.id);
    if (!card) return false;
    el("communityDock").open = false;
    card.focus({preventScroll: true});
    card.scrollIntoView({block: "center", behavior: "instant"});
    return true;
  }
};

// Size scrollable sheets to the space below the pinned miner.
function sizeAppPanels(){
  const hero=document.querySelector(".run-hero");
  if(!hero || !document.documentElement?.style)return;
  const bottom=Math.ceil(hero.getBoundingClientRect().bottom);
  document.documentElement.style.setProperty("--hero-bottom",bottom+"px");
  document.documentElement.style.setProperty("--panel-space","max(90px, calc(100dvh - "+(bottom+3)+"px))");
}
if(typeof ResizeObserver!=="undefined") {
  const pinObserver=new ResizeObserver(sizeAppPanels);
  pinObserver.observe(document.querySelector(".run-hero"));pinObserver.observe(document.querySelector(".native-top"));
}
window.addEventListener("resize",sizeAppPanels);
sizeAppPanels();

window.addEventListener("foodbudies:profile-ready",updateProfile);
window.addEventListener("foodbudies:reminders-ready",updateReminderHall);
document.addEventListener("foodbudies:languagechange",updateReminderHall);

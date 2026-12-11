(() => {
  "use strict";
  function node(tag, css, text) {
    const n = document.createElement(tag);
    if (css) n.className = css;
    if (text) n.textContent = text;
    return n;
  }
  function button(css, text, onClick) {
    const b = node("button", css, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }
  function link(css, text, href) {
    const a = node("a", css, text);
    a.href = href;
    if (/^https?:/.test(href)) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
    return a;
  }
  function icon(id) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 48 48");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(ns, "use");
    use.setAttribute("href", "assets/share-icons.svg#" + id);
    svg.append(use);
    return svg;
  }

  function render({ runUrl, inviteText = "" }) {
    const url = new URL(runUrl, location.href);
    if (!["http:", "https:"].includes(url.protocol)) throw new TypeError("邀请链接无效");
    const displayText = window.FoodBudiesLocale?.t(inviteText) ?? inviteText;
    const invitation = [displayText, url.href].filter(Boolean).join("\n");
    const enc = encodeURIComponent;
    const title = window.FoodBudiesLocale?.t("邀请饭搭子") ?? "邀请饭搭子";
    const sheet = node("section", "invite-sheet");
    const bar = node("div", "invite-link");
    const field = node("input", "invite-url");
    field.type = "text";
    field.readOnly = true;
    field.value = url.href;
    field.setAttribute("aria-label", "本场拼餐邀请链接");
    field.addEventListener("focus", () => field.select());
    const grid = node("div", "invite-grid");
    const panel = node("div", "invite-panel");
    panel.hidden = true;
    const status = node("p", "invite-feedback");
    status.setAttribute("role", "status");
    let activeTile;

    async function copy(value) {
      try {
        await navigator.clipboard.writeText(value);
        status.textContent = value === url.href ? "链接已复制" : "邀请已复制";
      } catch {
        field.value = value;
        field.focus();
        field.select();
        status.textContent = "已选中，长按或按复制键";
      }
    }
    function back() {
      panel.hidden = true;
      grid.hidden = false;
      status.textContent = "";
      if (activeTile) activeTile.focus();
    }
    function detail(heading) {
      grid.hidden = true;
      panel.hidden = false;
      status.textContent = "";
      const h = node("h3", "", heading);
      h.tabIndex = -1;
      const head = node("div", "invite-panel-head");
      head.append(h, button("invite-back", "返回", back));
      panel.replaceChildren(head);
      h.focus();
    }
    function showCode(heading, hint, platform) {
      detail(heading);
      try {
        const canvas = window.PoolQR.canvas(url.href);
        canvas.className = "invite-qr";
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "扫描二维码加入这场拼餐");
        const save = node("a", "invite-secondary", "保存二维码");
        save.href = canvas.toDataURL("image/png");
        save.download = "FoodBudies-" + (url.searchParams.get("day") || "invite") + ".png";
        panel.append(canvas);
        if (hint) panel.append(node("p", "", hint));
        panel.append(save);
        if (platform) panel.append(link("invite-primary", "打开 " + platform.name, platform.href));
      } catch {
        panel.append(node("p", "", "二维码暂时不可用，可复制上方链接。"));
      }
    }
    function manual(name, destination, hint, media) {
      detail(name);
      panel.append(node("p", "", hint));
      const go = link("invite-primary", "复制链接并打开 " + destination.name, destination.href);
      go.addEventListener("click", () => void copy(url.href));
      panel.append(go);
      if (media) panel.append(button("invite-secondary", "查看邀请二维码", () => showCode("邀请二维码", "", destination)));
    }
    function eventShare() {
      showCode("活动 / 直播","将二维码放到活动海报或直播画面里。");
      panel.append(link("invite-secondary","Facebook 活动","https://www.facebook.com/events/"),
        link("invite-secondary","YouTube 直播","https://www.youtube.com/livestreaming"));
    }
    async function systemShare() {
      if (typeof navigator.share === "function") {
        try { await navigator.share({title, text:displayText, url:url.href}); return; }
        catch (error) { if (error.name === "AbortError") return; }
      }
      detail("更多分享");
      panel.append(button("invite-primary", "复制整条邀请", () => copy(invitation)),
        link("invite-secondary", "发邮件", "mailto:?subject=" + enc(title) + "&body=" + enc(invitation)));
    }

    const ig = {name:"Instagram", href:"https://www.instagram.com/"};
    const fb = {name:"Facebook", href:"https://www.facebook.com/"};
    const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const smsURL = (isApple ? "sms:&body=" : "sms:?body=") + enc(invitation);
    const channels = [
      ["facebook","Facebook","https://www.facebook.com/sharer/sharer.php?u="+enc(url.href)],
      ["instagram-story","IG Story",()=>manual("Instagram Story",ig,"在限时动态里添加链接贴纸。",true)],
      ["whatsapp","WhatsApp","https://wa.me/?text="+enc(invitation)],
      ["instagram","Instagram",()=>manual("Instagram",{...ig,href:"https://www.instagram.com/direct/inbox/"},"把邀请链接粘贴给朋友。")],
      ["sms","短信",smsURL],
      ["messenger","Messenger",()=>manual("Messenger",{name:"Messenger",href:"https://www.messenger.com/"},"选一位朋友，粘贴邀请链接。")],
      ["linkedin","LinkedIn","https://www.linkedin.com/sharing/share-offsite/?url="+enc(url.href)],
      ["tiktok","TikTok",()=>manual("TikTok",{name:"TikTok",href:"https://www.tiktok.com/"},"可私信朋友，或把邀请二维码放进视频。",true)],
      ["email","邮件","mailto:?subject="+enc(title)+"&body="+enc(invitation)],
      ["x","X","https://x.com/intent/tweet?text="+enc(inviteText)+"&url="+enc(url.href)],
      ["facebook-story","FB Story",()=>manual("Facebook Story",{...fb,href:"https://www.facebook.com/stories/create/"},"可将邀请二维码加进限时动态。",true)],
      ["facebook-reel","FB Reel",()=>manual("Facebook Reel",{...fb,href:"https://www.facebook.com/reels/create/"},"可将邀请二维码加进短片。",true)],
      ["youtube","YouTube",()=>manual("YouTube",{name:"YouTube",href:"https://www.youtube.com/upload"},"在视频简介里粘贴链接，或在画面里加入二维码。",true)],
      ["instagram-reel","IG Reel",()=>manual("Instagram Reel",ig,"可将邀请二维码加进短片。",true)],
      ["snapchat","Snapchat","https://www.snapchat.com/share?link="+enc(url.href)],
      ["qr","二维码",()=>showCode("邀请二维码")],
      ["nextdoor","Nextdoor","https://nextdoor.com/sharekit/?source=FoodBudies&body="+enc(invitation)],
      ["events","活动 / 直播",eventShare],
      ["wechat","微信",()=>manual("微信",{name:"微信",href:/Android|iPhone|iPad|iPod/.test(navigator.userAgent)||isApple?"weixin://":"https://web.wechat.com/"},"把邀请链接粘贴到聊天或群里。",true)],
      ["more","更多分享",systemShare]
    ];
    for (const [id,label,target] of channels) {
      let tile;
      if (typeof target === "string") tile = link("invite-tile", "", target);
      else tile = button("invite-tile", "", () => { activeTile=tile; target(); });
      const fullLabel = label.replace(/^IG /,"Instagram ").replace(/^FB /,"Facebook ");
      tile.setAttribute("aria-label",fullLabel);
      tile.append(icon(id),node("span","",label));
      grid.append(tile);
    }
    bar.append(field,button("invite-primary","复制链接",()=>copy(url.href)));
    sheet.append(bar,grid,panel,status);
    document.getElementById("modalbody").replaceChildren(sheet);
  }
  window.PoolShare = {render};
})();

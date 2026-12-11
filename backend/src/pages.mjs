// Public web pages required for App Store submission (privacy policy, terms, support),
// the invite landing page, and the Universal Links association file.
import { forDay } from "./schedule.mjs";

const style = `body{font:16px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;max-width:720px;margin:0 auto;padding:24px;
color:#3a2f27;background:#fbf6ea}h1{color:#b72f23}h2{margin-top:2em}a{color:#b72f23}.card{background:#f6c945;border-radius:20px;padding:20px}`;

function page(title, body) {
  return new Response(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${style}</style></head>
<body>${body}</body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=600" } });
}

const contact = env => env.SUPPORT_EMAIL || "support@example.com";

export function privacyPage(env) {
  return page("FoodBudies 饭搭子 · 隐私政策 Privacy Policy", `
<h1>隐私政策 · Privacy Policy</h1>
<p>更新日期 Last updated: 2026-12-11</p>
<p>FoodBudies 饭搭子（“我们”）为校园学生提供拼餐、社区和取餐提醒服务。本政策说明我们收集哪些信息以及如何使用。</p>
<h2>我们收集的信息</h2>
<ul>
<li><b>账户信息</b>：通过“通过 Apple 登录”获得的匿名用户标识；您可选择提供的昵称和头像。</li>
<li><b>订单信息</b>：您加入的班次、购物篮、取餐点、预付与退款记录、饭搭子余额。</li>
<li><b>支付信息</b>：银行卡支付由 Stripe 处理，我们不会接触或保存您的完整卡号。</li>
<li><b>您发布的内容</b>：唠唠帖子、闲置清单、评论、点赞、提醒大厅消息及您上传的照片。</li>
<li><b>举报与屏蔽记录</b>：用于维护社区安全。</li>
</ul>
<p>我们不收集位置、通讯录或广告标识符，也不做跨应用追踪。语音转文字在设备上由 Apple 的语音识别完成，录音不会上传给我们。</p>
<h2>如何使用</h2>
<p>仅用于提供服务：组织拼餐和配送、计算并结算配送费、处理付款与退款、显示社区内容、处理举报。我们不出售个人信息。</p>
<h2>共享</h2>
<p>付款信息与 Stripe 共享以完成支付；数据托管在 Cloudflare。除法律要求外，不与其他第三方共享。</p>
<h2>保存与删除</h2>
<p>您可在 App「我的搭饭 → 个人设置 → 删除账号」随时删除账号。删除后您的资料、帖子、评论和图片会被移除；为满足财务记账要求，交易记录会在去除个人身份后保留。</p>
<h2>联系我们</h2>
<p><a href="mailto:${contact(env)}">${contact(env)}</a></p>
<hr>
<p lang="en">FoodBudies collects only what is needed to run campus group meal orders: an anonymous Sign in with Apple
identifier, optional nickname and avatar, your orders and wallet records, content you post, and reports. Card payments are
processed by Stripe; we never see full card numbers. We do not track you across apps or sell personal data. You can delete
your account in the app at any time (My Meals → Settings → Delete account). Contact: ${contact(env)}</p>`);
}

export function termsPage(env) {
  return page("FoodBudies 饭搭子 · 用户协议 Terms of Use", `
<h1>用户协议与社区规范 · Terms of Use</h1>
<p>更新日期 Last updated: 2026-12-11</p>
<h2>拼餐与付款</h2>
<p>每日上午 9 点（美国中部时间）截单。每人预付商品价格和 $5 配送费。10 人起送；成团后全趟 $50 配送费按截单人数平摊，多付部分退入饭搭子余额，可在下次拼餐抵扣。未成团时预付款原路退回。截单前可随时修改或退出，退款原路返回。</p>
<h2>社区规范（零容忍）</h2>
<p>禁止发布骚扰、仇恨、色情、暴力、违法、欺诈或侵犯他人权利的内容。您可以举报任何帖子、评论、消息或用户，也可以屏蔽用户。我们会在 24 小时内处理举报，移除违规内容并封禁违规账号。</p>
<h2>闲置交易</h2>
<p>闲置板块仅用于同学间发布信息，交易由双方自行完成，FoodBudies 不参与交易、不提供担保。</p>
<h2>联系</h2>
<p><a href="mailto:${contact(env)}">${contact(env)}</a></p>
<hr>
<p lang="en">There is no tolerance for objectionable content or abusive users. You can report content and block users in the app;
reports are reviewed within 24 hours and offending content and accounts are removed.</p>`);
}

export function supportPage(env) {
  return page("FoodBudies 饭搭子 · 帮助 Support", `
<h1>帮助与支持 · Support</h1>
<div class="card"><p><b>每日上午 9 点截单</b>，10 人起送。一份 $5 盒饭预付 $10（含 $5 配送费），20 人成团时每人实摊 $2.50，多出的 $2.50 退入饭搭子余额。</p></div>
<h2>常见问题</h2>
<p><b>未成团怎么办？</b> 预付款全部原路退回，通常 5–10 个工作日到账。</p>
<p><b>如何退出本趟？</b> 截单前在「搭」页面打开订单，选择退出，款项原路退回。</p>
<p><b>如何删除账号？</b> 「我的搭饭 → 个人设置 → 删除账号」。</p>
<p><b>举报不当内容？</b> 长按或点帖子右上角「…」→ 举报。</p>
<h2>联系我们</h2>
<p><a href="mailto:${contact(env)}">${contact(env)}</a></p>`);
}

export function invitePage(env, day) {
  const valid = forDay(day) ? day : null;
  const store = env.APP_STORE_URL || "https://apps.apple.com/";
  return page("FoodBudies 饭搭子 · 一起拼饭", `
<h1>FoodBudies 饭搭子</h1>
<div class="card"><p>你的同学邀请你一起拼${valid ? ` ${valid} ` : "今天"}的午饭！10 人起送，人越多配送费越便宜。每日上午 9 点（美国中部时间）截单。</p></div>
<p><a href="foodbudies://run/${valid || ""}">在 App 中打开</a> · <a href="${store}">下载 App</a></p>`);
}

export function appleAppSiteAssociation(env) {
  const appId = env.APPLE_TEAM_ID && env.APPLE_BUNDLE_ID ? `${env.APPLE_TEAM_ID}.${env.APPLE_BUNDLE_ID.split(",")[0]}` : null;
  return new Response(JSON.stringify({
    applinks: { details: appId ? [{ appIDs: [appId], components: [{ "/": "/run/*" }] }] : [] }
  }), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } });
}

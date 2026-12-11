/* Localize interface text without replacing controls or resetting focus, drafts or scroll. */
(() => {
  'use strict';
  const en = {
    '预付怎么算':'How prepayment works', '购物清单':'Shopping list', '修改后':'Revised total',
    '餐品按菜单价。每人先付 $5 配送费。':'Food is sold at menu price. Each person prepays $5 for delivery.',
    '满 10 人起送。截单后，整趟 $50 配送费由最终人数平摊。':'Delivery starts at 10 people. At cutoff, the final group splits the $50 delivery fee equally.',
    '多收的配送费自动退到饭搭子余额，下次拼餐可抵扣。':'Any delivery savings go straight to your FoodBudies balance for your next order.',
    '若截单时共 25 人':'If 25 people have joined at cutoff', '$50 ÷ 25 = $2 / 人':'$50 ÷ 25 = $2 per person', '每人退 $3 到余额':'$3 back to each person’s balance',
    '饭搭子 · 一起拼配送':'FoodBudies · Share delivery',
    '切换到语音输入':'Switch to voice input', '切换到键盘输入':'Switch to keyboard input',
    '按住转文字':'Hold to dictate', '松开转文字':'Release to finish', '表情':'Emoji', '相机':'Camera',
    '拍照':'Take photo', '从相册选择':'Photo library', '请用键盘上的麦克风听写。':'Use the microphone on your keyboard to dictate.',
    '字数已达上限':'Character limit reached',
    '搭':'Meals', '社区':'Community', '我的搭饭':'My Meals',
    '提醒大厅':'Reminders', '订单':'Orders', '个人设置':'Profile',
    '点赞':'Like', '取消点赞':'Unlike', '返回个人设置':'Back to profile',
    '点赞未保存，请重试':'Couldn’t save your like. Try again.',
    '搭搭':'DaDa', '问搭搭':'Ask DaDa', '搭搭，查看拼餐人数和配送费':'DaDa, show group size and delivery cost',
    '和搭搭聊聊？':'Chat with DaDa?', '想知道配送费？问搭搭。':'Ask DaDa about delivery.', '我的搭饭栏目':'My Meals sections',
    '主要页面':'Main sections', '返回搭':'Return to Meals', '返回菜单':'Back to menu',
    '菜单':'Menu', '餐品和饮品':'Food and drinks', '筛选菜单':'Menu filters', '全部':'All',
    '餐品':'Meals', '饮品':'Drinks', '示意图':'Sample photo', 'Pub Buffet 定制盒饭':'Pub Buffet Lunch Box',
    '人已拼':'joined', '调整演示人数':'Change demo count', '明尼苏达当地时间':'Minnesota local time',
    '上午 9 点截单':'Closes at 9 AM', '倒计时':'Time left', '距离截单':'Time until orders close',
    '每 5 人一面旗，10 人起送':'A flag every 5 people. Delivery starts at 10.',
    '沿途人数与人均配送费':'Milestones and delivery cost per person', '已成团':'Group confirmed',
    '未成团':'Minimum not met', '未起送':'Below minimum', '未开放':'Not open', '已截单':'Closed',
    '人数待同步':'Syncing count', '人数同步中':'Syncing count', '同步中…':'Syncing…', '连接中断':'Offline',
    '查看配送分摊规则':'How delivery is split', '配送分摊规则':'Delivery split', '配送怎么摊':'How we split delivery',
    '邀请饭搭子':'Invite friends', '配送':'Delivery', '知道了':'Got it', '人均配送':'Delivery per person',
    '饭搭子余额':'FoodBudies balance', '余额明细':'Balance history', '暂无余额变动':'No balance activity yet',
    '余额同步中':'Syncing balance', '等待重新连接':'Waiting to reconnect', '等待同步':'Waiting to sync',
    '本趟拼单':'This order', '还没有拼单':'No order yet', '去看菜单':'Browse menu',
    '正在核对拼单':'Checking your order', '查看上次拼单':'View previous order', '取餐点':'Pickup spot',
    '更换':'Change', 'Coffman 南门':'Coffman South Entrance', '示例':'Sample',
    '演示设置':'Demo settings', '试用设置':'Trial settings', '人数演示':'Demo count', '实时测试':'Live test',
    '拼单小票':'Order receipt', '预付':'Prepay', '已预付':'Prepaid', '未预付':'Unpaid',
    '去预付':'Review & pay', '先选餐品':'Select food', '查看拼单':'View order', '尚未选餐':'No food selected',
    '餐品小计':'Food subtotal', '成团时最多':'Maximum if confirmed', '预计合计':'Estimated total',
    '结算合计':'Final total', '未成团 · 应付':'Not confirmed · due', '实际配送':'Final delivery',
    '配送最多':'Maximum delivery', '预计配送':'Est. delivery', '预付配送':'Delivery deposit',
    '确认修改':'Confirm changes', '拼餐抵扣':'Used for a meal', '修改拼单':'Edit order', '退出退还':'Withdrawal refund',
    '配送退差':'Delivery credit', '未成团退还':'Group cancellation refund',
    '测试余额 · 可抵下次拼餐':'Demo balance · use on your next order', '退回饭搭子余额':'Returned to balance',
    '退回原支付方式（模拟）':'Returned to payment method (demo)', '已退预付款':'Prepayment refunded',
    '已退出本趟':'You left this run', '本趟未成团':'Minimum not met', '已成团 · 已结算':'Confirmed · settled',
    '已预付，等待截单':'Prepaid · waiting for cutoff', '本趟尚未预付':'Payment pending', '本趟已截单':'Orders closed',
    '已模拟预付':'Demo prepayment', '配送差额已入余额':'Delivery savings credited', '配送差额':'Delivery savings',
    '成团时配送最多':'Delivery cap if confirmed', '预计退入余额':'Estimated balance credit',
    '改餐品或取餐点':'Edit items or pickup', '退出本趟':'Leave this run', '原已预付':'Already prepaid',
    '用饭搭子余额抵扣':'Use FoodBudies balance', '余额抵扣':'Balance applied', '其他方式（模拟）':'Other payment (demo)',
    '本次退还':'Refund now', '本次补付':'Additional payment', '本次预付':'Prepay now', '确认预付':'Review prepayment',
    '确认模拟付款':'Confirm demo payment', '确认修改并退款':'Save and refund', '保存修改':'Save changes',
    '模拟支付，不会实际扣款':'Demo payment · no charge', '选校园取餐点':'Choose a pickup spot',
    '试演人数变化':'Try a group size', '实时联调班次':'Live test run', '退出本趟？':'Leave this run?',
    '重置人数演示？':'Reset the demo?', '模拟截单？':'Close this demo run?', '演示邀请 · 本机拼单不会同步':'Demo invitation · orders stay on this device',
    '10 人起送，整趟配送共 $50。下单时每人先付 $5 配送，截单后按人数平摊。多付的部分退入饭搭子余额，未成团原路全退。':
      'Delivery starts at 10 people. The run costs $50. Each person prepays $5 for delivery. At cutoff, the group splits the cost and any savings go to your FoodBudies balance. If fewer than 10 join, payments are fully refunded.',
    '同一账号只摊一份配送费。按美分分摊，每人最多相差 1 美分。':'Each account pays one share. Shares can differ by one cent due to rounding.',
    '三个站点共享同一趟车。时段为示例。':'One run serves all three pickup spots. Times are examples.',
    '进入实时测试班次':'Open live test', '看 22 人拼单演示':'Try the 22-person demo',
    '本机演示 · 不会扣款或发出订单':'Local demo · no orders or charges', '已确认':'Confirmed', '当前状态':'Status',
    '拼单中':'Open', '模拟截单':'Simulate cutoff', '下一天 08:18':'Next day, 8:18 AM', '重置示例':'Reset demo',
    '同一趟的确认人数在页面打开时每 3 秒更新。同一账号跨设备仍只算一人。':'The confirmed count updates every 3 seconds. Each account counts once across devices.',
    '打开链接即可查看班次，登录后可确认加入。当前为测试班次，不会送餐或扣款。':'Open the link to view the run. Sign in to join. This is a test run without delivery or charges.',
    '回到班次':'Back to run', '全额退还':'Full refund', '继续拼':'Stay in group', '确认退出':'Confirm withdrawal',
    '将清除本设备所有演示拼单、余额和明细，回到 22 人示例。':'Clear this device’s demo orders, balance and history, then reset the group to 22.',
    '重置演示':'Reset demo', '确认模拟截单':'Confirm demo cutoff', '关闭':'Close', '返回':'Back',
    '请先登录再确认拼单。':'Sign in to confirm your order.', '未能确认结果，请重试。':'Unable to confirm. Please try again.',
    '你已退出本趟':'You left the run', '金额已更新，请重新确认':'The amount changed. Please confirm again.',
    '网络超时，正在复核结果。':'Connection timed out. Checking the result…', '未能保存人数':'Could not save the count',
    '未能重置演示':'Could not reset the demo', '未能保存模拟结算，请刷新重试':'Could not save settlement. Refresh to retry.',
    '本次演示数据关闭后清除':'Demo data lasts for this session', '社区试用数据关闭后清除':'Community demo data lasts for this session',
    '拼单试用数据关闭后清除':'Order demo data lasts for this session',
    '本场拼餐邀请链接':'Invitation link for this run', '链接已复制':'Link copied', '邀请已复制':'Invitation copied',
    '已选中，长按或按复制键':'Selected. Press and hold or use Copy.', '扫码加入':'Scan to join',
    '扫描二维码加入这场拼餐':'Scan to join this run', '保存二维码':'Save QR code',
    '二维码暂时不可用，可复制上方链接。':'QR code unavailable. Copy the link above.',
    '查看邀请二维码':'View invitation QR code', '邀请二维码':'Invitation QR code', '活动 / 直播':'Events / live',
    '将二维码放到活动海报或直播画面里。':'Add the QR code to your event poster or livestream.',
    'Facebook 活动':'Facebook events', 'YouTube 直播':'YouTube Live', '更多分享':'More ways to share',
    '复制整条邀请':'Copy invitation', '发邮件':'Send email', '短信':'Text', '邮件':'Email',
    '二维码':'QR code', '微信':'WeChat', '复制链接':'Copy link', '邀请链接无效':'Invalid invitation link',
    '在限时动态里添加链接贴纸。':'Add a link sticker to your story.', '把邀请链接粘贴给朋友。':'Paste the invitation link into a message.',
    '选一位朋友，粘贴邀请链接。':'Choose a friend and paste the invitation link.',
    '可私信朋友，或把邀请二维码放进视频。':'Message a friend or include the invitation QR code in your video.',
    '可将邀请二维码加进限时动态。':'Add the invitation QR code to your story.',
    '可将邀请二维码加进短片。':'Add the invitation QR code to your reel.',
    '在视频简介里粘贴链接，或在画面里加入二维码。':'Paste the link in your video description or add the QR code to the video.',
    '把邀请链接粘贴到聊天或群里。':'Paste the invitation link into a chat or group.',
    '唠唠':'Chat', '闲置':'Marketplace', '发帖':'New post', '发闲置':'List items', '发布':'Post', '取消':'Cancel',
    '展开更多':'Show more', '发送':'Send', '评论':'Comments', '重试':'Try again', '物品':'Item',
    '问这件':'Ask about this', '返回闲置':'Back to marketplace', '写评论':'Write a comment',
    '发表评论':'Post a comment', '评论内容':'Comment text', '取消关联':'Unlink', '读取评论…':'Loading comments…',
    '读取中…':'Loading…', '评论未保存，请重试':'Comment could not be saved. Try again.',
    '评论暂时无法读取':'Comments are unavailable', '附件暂不可用':'Attachment unavailable', '帖子视频':'Post video',
    '饭搭子分享的图片':'Image from this post', '这台设备暂时无法显示此附件':'This device cannot display this attachment',
    'Pub Buffet 定制盒饭示意':'Sample Pub Buffet lunch box', '本趟暂无这道菜':'This dish is unavailable for this run',
    '这趟还没有讨论':'No discussions yet', '还没有二手帖子':'No listings yet', '暂时无法打开社区':'Community is unavailable',
    '社区暂时无法打开':'Community is unavailable', '照片暂时无法显示':'Photo unavailable',
    '发布闲置清单':'Publish a listing', '物品名称':'Item name', '例如台灯':'e.g. Desk lamp', '价格 $':'Price $',
    '换照片':'Change photo', '加照片':'Add photo', '移除照片':'Remove photo', '上移':'Move up',
    '删除':'Delete', '＋ 添加物品':'＋ Add item', '相册多选':'Select photos', '保存中…':'Saving…',
    '请填写物品名称':'Enter an item name', '请输入有效价格（如 0 或 8.50）':'Enter a valid price, e.g. 0 or 8.50',
    '请填写 0 至 999999.99 美元的价格，最多两位小数':'Enter a price from $0 to $999,999.99, with up to 2 decimals',
    '已发布':'Posted', '未能发布，请重试':'Could not post. Try again.', '请选择支持的照片格式':'Choose a supported image format',
    '这张照片为空，请重新选择':'This photo is empty. Choose another.',
    '发布帖子':'Publish a post', '当前社区支持单件发布':'This community accepts one item per post',
    '聊聊这趟拼餐…':'Talk about this run…', '想转让什么？':'What are you selling?', '帖子内容':'Post content',
    '关联餐品':'Link a dish', '关联餐品（选填）':'Link a dish (optional)', '价格 $（选填）':'Price $ (optional)',
    '二手价格（美元）':'Item price (USD)', '选择图片或视频':'Choose a photo or video', '＋ 图片或视频':'＋ Photo or video',
    '所选图片':'Selected photo', '所选视频':'Selected video', '移除':'Remove', '文件是空的，请重新选择':'This file is empty. Choose another.',
    '此文件格式暂不支持':'Unsupported file format', '写点内容，或加一张图片、一段视频':'Write something or add a photo or video',
    '价格可填 0 至 999999.99 美元，最多两位小数':'Enter a price from $0 to $999,999.99, with up to 2 decimals',
    '社区分类':'Community sections', '帖子列表':'Posts', '本机存储已满，请换个小文件再试。':'Device storage is full. Try a smaller file.',
    '社区暂时无法访问本机存储，请稍后再试。':'Device storage is unavailable. Try again later.',
    '请关闭其他饭搭子页面，再打开社区。':'Close other FoodBudies tabs, then reopen Community.',
    '请选择有效的拼餐班次。':'Choose a valid run.', '请选择有效的拼餐日期。':'Choose a valid run date.',
    '请选择支持的图片或视频文件。':'Choose a supported photo or video.', '视频请小于或等于 40 MB。':'Choose a video under 40 MB.',
    '图片请小于或等于 10 MB。':'Choose a photo under 10 MB.', '请输入有效的闲置价格，最多两位小数。':'Enter a valid price, with up to two decimals.',
    '请至少添加一件闲置。':'Add at least one item.', '每件闲置都需要唯一的商品编号。':'Each item needs a unique ID.',
    '每件闲置可以选择一张支持的图片。':'Choose one supported photo per item.',
    '无法读取选中的文件，请重新选择后再发布。':'Could not read the file. Choose it again.',
    '请先写评论。':'Write a comment first.', '请选择这条帖子里的商品。':'Choose an item from this listing.',
    '这条帖子已无法查看。':'This post is no longer available.', '这条帖子里没有这件商品。':'Item not found in this listing.'
  };
  Object.assign(en, {
    '到餐通知':'Meal arrivals', '模拟到餐通知':'Simulate arrival', '发布到餐通知':'Post arrival',
    '管理员':'Admin', '餐到了':'Meal arrived', '今天到餐会在这里提醒':'Today’s meal arrivals will appear here',
    '通知':'Message', '回复':'Replies', '写回复':'Write a reply', '本机演示':'Local demo', '本机试用':'Local demo',
    '刷新':'Refresh', '加载中…':'Loading…', '暂时无法读取提醒':'Couldn’t load reminders',
    '登录后可回复':'Sign in to reply', '我':'Me', '本场拼餐':'This run', '说点什么…':'Say something…', '发到唠唠':'Post to Chat', '唠唠消息':'Chat message', '添加照片':'Add a photo', '移除附件':'Remove attachment'
  });

  // Substitution is limited to known interface frames. Captures containing a seller's item
  // name or a pickup name are passed through verbatim, including punctuation.
  const rules = [
    [/^(\d+)人$/, (_, n) => n + ' ppl'],
    [/^([+−]?\d+) 人$/, (_, n) => n + (n === '1' ? ' person' : ' people')],
    [/^(\d+) 人 · 起送$/, (_, n) => n + ' people · minimum'],
    [/^(\d+) 人 · 含你$/, (_, n) => n + ' people · including you'],
    [/^约(\$[\d.,]+)$/, (_, fee) => '≈' + fee],
    [/^(约?)(<?\$[\d.,]+) \/ 人$/, (_, approx, fee) => (approx ? '≈' : '') + fee + ' / person'],
    [/^配送 (约?)(<?\$[\d.,]+) \/ 人$/, (_, approx, fee) => 'Delivery ' + (approx ? '≈' : '') + fee + ' / person'],
    [/^还差 (\d+) 人起送$/, (_, n) => n + ' more to deliver'],
    [/^已选 (\d+) 份$/, (_, n) => n + (n === '1' ? ' item' : ' items')],
    [/^(\d+) 人已拼(，调整演示人数)?$/, (_, n, demo) => n + ' joined' + (demo ? ', adjust demo count' : '')],
    [/^(\d+) 人已拼，10 人起送，下一面旗 (\d+) 人$/, (_, n, next) => n + ' joined. Minimum 10. Next flag: ' + next],
    [/^(\d+) 人(起送)?，(已达成|待达成)，(未起送|人均配送 (.+))$/, (_, n, min, status, desc, fee) =>
      n + ' people' + (min ? ', minimum' : '') + ', ' + (status === '已达成' ? 'reached' : 'ahead') + ', ' + (fee ? english(fee) + ' per person' : 'below minimum')],
    [/^(\d\d\/\d\d) · 上午 9 点截单$/, (_, date) => date + ' · Closes at 9 AM'],
    [/^(Coffman 南门|7 West|Wahu) · ([\d:–]+)（示例）$/, (_, stop, time) => english(stop) + ' · ' + time + ' (sample)'],
    [/^([\d:–]+)（示例）$/, (_, time) => time + ' (sample)'],
    [/^(\d\d\/\d\d) · (拼餐抵扣|修改拼单|退出退还|配送退差|未成团退还)$/, (_, date, reason) => date + ' · ' + en[reason]],
    [/^可用 (\$[\d.,]+)$/, (_, amount) => amount + ' available'],
    [/^(增加|减少)(.+)$/, (_, kind, product) => (kind === '增加' ? 'Add ' : 'Remove ') + english(product)],
    [/^在菜单中查看 (.+)$/, (_, product) => 'View ' + english(product) + ' on the menu'],
    [/^Pub Buffet 定制盒饭(\s*(?:×|　\$).*)$/, (_, rest) => en['Pub Buffet 定制盒饭'] + rest],
    [/^按 (\d+) 人预计，配送 (\$[\d.,]+)，可退 (\$[\d.,]+)。截单成团后，配送差额自动退入饭搭子余额。未成团原路全退。$/,
      (_, n, delivery, credit) => 'With ' + n + ' people, delivery is about ' + delivery + ' and your estimated credit is ' + credit + '. At cutoff, savings go to your FoodBudies balance. If the run falls short, all payments are refunded.'],
    [/^满 10 人起送。截单成团后，配送差额自动退入饭搭子余额。未成团原路全退。$/, () => 'Delivery starts at 10 people. At cutoff, delivery savings go to your FoodBudies balance. If the run falls short, all payments are refunded.'],
    [/^当前 (\d+) 人。按最终人数结算，配送差额退入每位已预付饭搭子的余额。$/, (_, n) => n + ' people joined. The final count sets your share. Delivery savings go to each prepaid member’s balance.'],
    [/^当前 (\d+) 人。不足 10 人，模拟预付款原路全退。$/, (_, n) => n + ' people joined. Below 10, all demo prepayments are refunded.'],
    [/^（(演示|测试班次)）(\d\d\/\d\d) 一起拼餐？已有 (\d+) 人平摊 \$50 配送，明州时间上午 9 点截单。$/,
      (_, kind, date, n) => '(' + (kind === '演示' ? 'Demo' : 'Test run') + ') Join our ' + date + ' meal run! ' + n + ' people are splitting $50 delivery. Order by 9 AM Minnesota time.'],
    [/^打开 (.+)$/, (_, destination) => 'Open ' + english(destination)],
    [/^复制链接并打开 (.+)$/, (_, destination) => 'Copy link and open ' + english(destination)],
    [/^评论 (\d+)$/, (_, n) => n + (n === '1' ? ' comment' : ' comments')],
    [/^查看清单 · (\d+) 件$/, (_, n) => 'View listing · ' + n + (n === '1' ? ' item' : ' items')],
    [/^闲置清单 · (\d+) 件$/, (_, n) => 'Listing · ' + n + (n === '1' ? ' item' : ' items')],
    [/^第 (\d+) 件物品$/, (_, n) => 'Item ' + n],
    [/^第 (\d+) 件：(.+)$/, (_, n, error) => 'Item ' + n + ': ' + english(error)],
    [/^关于 (.+)$/, (_, name) => 'About ' + name],
    [/^问这件：(.+)$/, (_, name) => 'Ask about ' + name],
    [/^(.+)的待发照片$/, (_, name) => 'Selected photo: ' + name],
    [/^(.+)的照片$/, (_, name) => 'Photo: ' + name],
    [/^每张照片最多 (\d+) MB$/, (_, mb) => 'Up to ' + mb + ' MB per photo'],
    [/^附件太大，最大 (\d+) MB$/, (_, mb) => 'Choose a file under ' + mb + ' MB'],
    [/^请填写商品名称，最多 (\d+) 个字符。$/, (_, n) => 'Enter an item name of up to ' + n + ' characters.'],
    [/^文字最多 (\d+) 个字符。$/, (_, n) => 'Use up to ' + n + ' characters.']
  ];
  function english(input) {
    if (typeof input !== 'string' || !/[\u3400-\u9fff]/.test(input)) return input;
    const key = input.trim();
    let result = Object.hasOwn(en, key) ? en[key] : undefined;
    if (result === undefined) {
      for (const [pattern, render] of rules) {
        const match = pattern.exec(key);
        if (match) { result = render(...match); break; }
      }
    }
    return result === undefined ? input : input.replace(key, () => result);
  }

  const storageKey = 'foodbudies-locale';
  function preferences() {
    return window.FoodBuddiesStandalone?.storage || window.localStorage;
  }
  let language = 'zh';
  try { if (preferences().getItem(storageKey) === 'en') language = 'en'; } catch {}
  const textCopies = new WeakMap();
  const attrCopies = new WeakMap();
  const attrs = ['aria-label', 'placeholder', 'alt', 'title'];
  const skip = 'script,style,template,noscript,svg,[translate="no"],#fb-language,' +
    '.community-post-text,.community-comments,.community-post-meta>b,.community-post-meta>.avatar,' +
    '.market-preview-item>b,.market-preview-item>h4,.community-file-selection>span';
  function translatedValue(source, explicit) {
    return language === 'en' ? (explicit === null ? english(source) : explicit) : source;
  }
  function translateText(node) {
    const current = node.data;
    const previous = textCopies.get(node);
    const source = previous?.display === current ? previous.source : current;
    const explicit = node.parentElement?.getAttribute('data-en') ?? null;
    const display = translatedValue(source, explicit);
    if (display !== source) textCopies.set(node, {source, display});
    else textCopies.delete(node);
    if (current !== display) node.data = display;
  }
  function translateAttributes(el) {
    let copies = attrCopies.get(el);
    for (const name of attrs) {
      const current = el.getAttribute(name);
      if (current === null) continue;
      const previous = copies?.get(name);
      const source = previous?.display === current ? previous.source : current;
      const display = translatedValue(source, null);
      if (source !== display) {
        if (!copies) { copies = new Map(); attrCopies.set(el, copies); }
        copies.set(name, {source, display});
      } else copies?.delete(name);
      if (display !== current) el.setAttribute(name, display);
    }
  }
  function localize(node, fromOutside = true) {
    if (!node?.isConnected) return;
    if (node.nodeType === Node.TEXT_NODE) {
      if (!fromOutside || !node.parentElement?.closest(skip)) translateText(node);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || (fromOutside ? node.closest(skip) : node.matches(skip))) return;
    translateAttributes(node);
    if(node.tagName==='TEXTAREA')return; // Localize its placeholder, never its user-entered value.
    for (let child = node.firstChild; child; child = child.nextSibling) localize(child, false);
  }

  function apply(next, save = true) {
    if (next !== 'zh' && next !== 'en') return;
    language = next;
    if (save) try { preferences().setItem(storageKey, next); } catch {}
    document.documentElement.lang = next === 'en' ? 'en' : 'zh-CN';
    const title = '饭搭子 · 一起拼配送';
    document.title = next === 'en' ? en[title] : title;
    localize(document.body);
    const globe = document.getElementById('fb-language');
    if(globe) {
      globe.setAttribute('aria-label',next === 'zh' ? '切换至 English' : 'Switch to 中文');
      globe.querySelector('[data-language-target]').textContent = next === 'zh' ? 'EN' : '中';
    }
    document.dispatchEvent(new CustomEvent('foodbudies:languagechange', {detail: {language: next}}));
  }

  const locale = {get: () => language, set: apply, t: value => language === 'en' ? english(value) : value};
  window.FoodBudiesLocale = locale;
  function start() {
    const globe = document.getElementById('fb-language');
    // Keep the insertion point (and mobile keyboard) when a writer taps the globe.
    // Tab/Enter/Space continue to use normal native button focus and activation.
    globe?.addEventListener('pointerdown', event => {
      if (event.button === 0 && document.activeElement?.matches('input, textarea, [contenteditable="true"]')) event.preventDefault();
    });
    globe?.addEventListener('click', () => apply(language === 'zh' ? 'en' : 'zh'));
    apply(language, false);
    // Renderers may refresh individual rows, counts and accessible labels asynchronously.
    // Walk just the changed subtrees. Never write to form values or user-authored content.
    const observer = new MutationObserver(records => {
      if (language !== 'en') return;
      for (const mutation of records) {
        if (mutation.type === 'childList') for (const node of mutation.addedNodes) localize(node);
        else if (mutation.type === 'characterData') localize(mutation.target);
        else if (!mutation.target.closest(skip)) translateAttributes(mutation.target);
      }
    });
    observer.observe(document.body, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:attrs});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
  else start();
})();

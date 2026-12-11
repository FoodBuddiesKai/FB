# 在现有 iOS App 中接入

在 Xcode 里选择 Add Local Package，将本目录的 FoodBudiesKit 加入现有 App target。最低目标 iOS 16。主视觉稿、所有页面和点击状态在上一级目录。这个 Swift package 提供拼餐卡、系统分享和批量发闲置组件。宿主沿用自己的路由、账户、支付和社区。

## 导航、语言和余额

把 `MealLanguagePicker()` 放在品牌行右侧。地球图标旁用 EN 或 中 提示目标语言，点图标或提示都会在原页面切换中英文，读屏名称报出下次点击要切换到的语言。拼餐卡下方用 `MealNavigationTabs(destination: $destination)`。进入「我的搭饭」选中 `.hall`。同排的「提醒大厅 / 订单 / 个人设置」对应 `.hall`、`.orders`、`.profile`，支付成功、「查看订单」及原来的订单深链选中 `.orders`。`.menu` 和 `.community` 对应前两个一级标签。一级导航固定显示「搭 / 社区 / 我的搭饭」。在唠唠、闲置、提醒大厅或订单中，点导航的「搭 / Meals」可回到菜单。用宿主的页面状态保存购物车、草稿和本班次，切语言与页面时继续使用这些状态。

订单内容第一项放 `MealBalanceCard(balanceCents: account.balanceCents, showLedger: openLedger)`，其下接订单或空状态。账户仍在加载时传 nil；服务端返回 0 时显示 $0.00。语言选择、导航、矿车和余额示例共用 `MealLanguage.preferenceKey`。宿主内容与原生组件其余文案用 App 同一语言的字符串资源。提醒大厅的客户端、共享服务端及数据合同见 [提醒服务](../reference/REMINDERS.md)。

### 个人设置与搭搭

为已登录用户创建一份 `MealPersonalAccount`，在整个 App、帖子列表和详情里复用。按不变的账号 ID 创建它；切换账户时更换实例并清除上一个用户的导航。用 `.task { await account.load() }` 加载，再把 `.environment(\.dadaOutfit, account.data.outfit)` 注入共享黄卡和标签页的父视图。父视图用 @StateObject 或 @ObservedObject 订阅这个实例。搭搭（英文 DaDa）在各标签使用同一造型，读屏、问答、灯光和里程碑照常工作。

`.profile` 页面挂载 `MealPersonalSettings(account: account, loadPosts: loadAuthorizedPosts, openPost: openExistingThread)`。昵称最多 24 个字符，清空可恢复默认显示名。头像支持换图、移除、取消，保存时写入居中裁剪的 256 × 256 JPEG。选造型先预览，按「保存」应用。原味、青芽和小厨的稳定 ID 是 classic、sprout、chef。头像由用户照片提供；搭搭换装仅改变矿车里的角色。未提交的编辑或选图草稿在取消时丢弃。

`loadAuthorizedPosts(scope)` 返回宿主有权打开的唠唠帖子及闲置清单，包含稳定作者 ID、类型、帖子 ID、摘要和发布时间。可从本机仓库筛选，也可调用带分页的「我的帖子」和「我赞过的」服务，收齐对应列表后返回。昵称、头像和账号 ID 分开；改名后仍按原作者 ID 过滤。“我赞过的”按点赞时间倒序，撤赞会即时移除。原帖或整个清单只能在可访问时展示。点击条目关闭清单弹层并调用同一个详情路由。对于以照片为主的唠唠，宿主可用原帖首张图说明作摘要。帖子列表、详情和个人清单的点赞键均使用 `MealPostLikeButton(account: account, post: key)`，键由帖子种类和真实 ID 组成。

本机可用 `LocalPersonalAccountRepository(accountID:original:directory:)`，directory 指向 Application Support 下的专用文件夹。每个账号独立保存资料、穿搭与点赞，一次变更原子写入，重新启动后加载。正式 App 以现有登录会话实现 `PersonalAccountRepository` 的 fetch 和 apply；校验用户权限、头像内容、帖子可见性与名称长度。点赞按账号及帖子键写入期望的布尔值，重复提交保持同一条；返回服务端确认的结果再更新视图。加载/保存失败保留原数据。显示自己的新资料使用账号数据，其他作者资料由宿主既有公共资料接口读取。余额与订单继续走原来的账本和订单接口，与资料、穿搭和点赞分开保存。

### 接回现有 Campus chat

「我的搭饭 → 提醒大厅」可以直接复用宿主的消息列表和头像。普通消息在底部挂载 `ReminderMessageComposer(draft: $hallDraft, send: sendHallMessage)`，顺序为输入框、发送、相机。宿主的提醒和引用回复保留原权限与专用输入。大厅和唠唠各自持有草稿。用当前校园、班次和明州服务日确定这一趟的会话。班次状态与聊天内容分别订阅，切换提醒大厅与订单时保留上方搭搭。只让聊天记录上下滚动，底部输入框随键盘安全区移动。

把通知、普通消息和通知回复按发送时间组成一条时间线。界面根据本人的账号决定气泡靠哪一侧，根据作者身份而非显示名合并相邻消息。到餐通知气泡保留管理员身份与取餐点；引用回复带上所回复的通知。切换中文和 English 时保留输入、图片预览和原始消息文本。发送操作由用户点箭头触发。

## 固定拼餐卡

在宿主安全区内将 CampusRunHeader 放在下方 ScrollView 和页面切换容器之外。状态由同一个班次 view model 提供。收到服务端人数和 cutoffAt 后更新参数。serverClockOffset 是同步时服务端时间减设备时间，单位为秒。每次重新连接或 App 回到前台时校正。邀请按钮在服务端标为已关闭或倒计时归零时收起。

```swift
CampusRunHeader(count: run.confirmedCount,
                cutoff: run.cutoffDate,
                closed: run.isClosed,
                serverClockOffset: run.clockOffset,
                allowsMinerHint: !modalOpen && !editing && !voiceActive && !checkingOut,
                minerActivity: interactionSerial) {
    router.showInvite(for: run.id)
}
```

示例中的 run、router 来自宿主。卡片左上第一行显示倒计时或已截单状态，第二行显示「上午 9 点截单」，右下保留邀请。调整本机演示人数、模拟截单与切日均从演示设置进入。矿车按已确认的不同人数推进。三个旗标显示班次平均价，个人订单按后端返回的精确美分。20 到 24 人时三旗固定为 15/20/25。点搭搭在车的右上展开每人配送及下一档报价，点「问一句」可查实时配送费、当地上午 9 点截单或余额退差，再点搭搭可收起报价；未到 10 人时说明起送差额。截单后只显示本趟结果。无人操作、页面可见 45 秒后，偶尔提示「点我，随时聊聊！」，5 秒后收起、至少间隔 3 分钟、每次打开最多两次。第二次的提示是「想知道配送费？问我呀。」对话和报价期间头灯静亮；减少动态效果或已截单时也采用静态亮度。宿主在点击、切标签、滚动结束时递增 interactionSerial，在输入、收音、弹窗或核单时传入 allowsMinerHint: false。矿车从 20 人旗出发，每多一人走向 25 人旗的五分之一，22 人时为 40%，23 人时为 60%。25 人旗移到中间时，车中心、进度填充末端与旗杆共用同一条轨道坐标。视窗和矿车以同一次 0.48 秒动画移动，系统开启「减少动态效果」时即时更新。切换「搭 / 社区 / 我的搭饭」时使用同一班次订阅。顶部用 App 现有字标或参考实现中的透明 foodbudies-wordmark.svg，页面里只出现一处「饭搭子」。

将各页自己的操作直接放进该页底部安全区，并将唠唠草稿、闲置条目、提醒留言和购物篮状态保存在导航容器之外。互动示例中的 modalOpen、editing、voiceActive、checkingOut 和 interactionSerial 是宿主数据。

## 菜单底栏

在「搭」菜单的底部安全区挂载 `MealCartBar(amountCents: order.displayTotalCents, state: .readyToPrepay, showItems: openCartDetails, openOrder: openOrderReview)`。宿主从当前班次、当前购物篮与订单状态提供实际总额；分单位金额未知时传 nil。番茄红金额打开购物明细，旁边的标签和展开箭头用暖灰棕。开放且尚未付款时，旁边独立的「预付」打开说明。右侧「去预付」打开核对页，用户在核对页确认后才提交付款。已付、已结算、未成团和改单采用对应的 `MealCartBarState`，状态文字仅用于显示。空购物篮用 `.chooseItems`，仍可查看说明。大字号时底栏可分两行，金额、预付说明和核单按钮保留各自的读屏名称和点按区域。

## 分享与回流

CampusInvite 用宿主提供的公开 HTTPS 班次入口、runID 和服务日期生成邀请链接。点击复制时调用 copyLink()。点击二维码时调用 qrImage()，在面板里居中显示，保留白边。点击「更多」时用 .sheet 展示 SystemInviteSheet(invite: invite)。用户退出系统分享时关闭该系统操作并返回原邀请页。具体平台的入口顺序、应用缺席时的复制/二维码路径和返回动作见交互验收。确认分享与关闭面板均不改变已拼人数。

分享链接只能指向访问者有权限浏览的班次。接入团队需要在实际生产域名和 App 中配置 Associated Domains、apple-app-site-association、Universal Link 接收与未安装 App 的落地页。历史邀请保留原班次日期。

## 唠唠底栏

在社区的「唠唠」标签，用原有帖子列表和评论接口。在列表的 `.safeAreaInset(edge: .bottom)` 中放 `TalkQuickComposer(draft: $talkDraft, publish: publishTalk)` 或复用已有的等效输入组件。宿主按班次保存 `TalkPostDraft`。从左到右排列语音、输入框、表情和相机。草稿有内容时，发送箭头出现于输入框右端。表情插入草稿。点相机可拍照或从相册选择，取消会保留草稿。一条帖子可包含文字、一张照片，或两者。成功后刷新唠唠列表和评论入口。失误选图可移除，发送失败时保留原稿。同屏仅保留社区输入底栏，购物篮的已选内容由拼餐状态保存。

点语音键后按住输入区转写，松开填入草稿。上滑松手可取消录音。终止收音会释放麦克风；需要真机确认权限流程、锁屏、来电中断、相机取消和录音转写。宿主 Info.plist 用中英文填入 `NSMicrophoneUsageDescription`、`NSSpeechRecognitionUsageDescription`、`NSCameraUsageDescription`。功能按使用申请权限，系统照片选择器采用用户逐张选择。支持本机识别时优先使用本机，其余由系统识别服务处理。没有可用语音识别时回到可编辑文字栏。

## 批量发闲置

在闲置列表的 `.safeAreaInset(edge: .bottom)` 放 `MarketListingBar(openComposer: openMovingSale)`。点按后进入编辑器。这个位置由当前标签和页面状态决定：搭用购物篮，唠唠用输入栏，闲置列表用发闲置按钮。进入清单详情或编辑器后只保留其自己的操作。购物篮由独立的订单模型持有。


在社区下方的内容区打开 `MovingSaleComposer`。每行保留稳定的 UUID、物品名、美元价格和可选 JPEG。相册多选按选择顺序填进现有空照片位，多出的照片自动新增物品行；删除或上移都携带同一件物品的价格和照片。$0 可发布，照片可留空。iOS 的照片读取会处理方向并输出适合清单的 JPEG。

```swift
MovingSaleComposer(
    publish: { items in
        try await community.publishMovingSale(items)
    },
    onPublished: { router.showSecondhandFeed() },
    onCancel: { router.showSecondhandFeed() }
)
```

`community` 和 `router` 为宿主服务。宿主在一次发布中生成一条闲置帖子及其有序的 items，将 `item.id.uuidString`、`name`、`priceCents` 和可选照片映射到每件物品。先上传关联图片，再由服务端一次提交整条帖子。失败时让用户在草稿中重试。同一发布请求重试沿用宿主的幂等键。列表依据是否有 items 识别原有单件帖，按物品 ID 加载图和关联评论。同一交接包的 JavaScript 参考实现提供了实际字段与验收示例。相册多选使用系统照片选择器。[Apple PhotosPicker](https://developer.apple.com/documentation/photosui/photospicker)

## 验证

在团队的 Xcode 环境打开 Package.swift，选择 iPhone 模拟器并运行 Product → Test。测试覆盖 5 人间距、滚动超过 50 人、均价显示、归零、邀请链接和二维码。请在实际 iPhone 上验收小屏字体、系统分享、扫码回流与减少动态效果。交接环境未提供 Xcode；本包没有签名、真机安装或支付回调的实测记录。

[Apple 系统分享](https://developer.apple.com/documentation/uikit/uiactivityviewcontroller) · [SwiftUI/UIKit 适配](https://developer.apple.com/documentation/swiftui/uiviewcontrollerrepresentable)

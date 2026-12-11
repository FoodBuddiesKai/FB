# FoodBudies 饭搭子 · App 开发交接

最新版（2026-12-11）。线上交互原型使用演示数据和本机存储，无真实扣款。开发时接入原 App 的账户、订单、支付、消息及社区服务。

一、核心界面
- 顶部始终显示每日上午 9 点截单的倒计时（America/Chicago）、连续矿车轨道及邀请饭搭子。10 人起送，每 5 人一面旗，只显示连续三档且无终点。搭搭（DaDa）可点击问配送及退款规则。问答时头灯暂停闪动。
- 一级导航：搭 / 社区 / 我的搭饭。社区二级：唠唠 / 闲置。我的搭饭二级：提醒大厅 / 订单 / 个人设置。右上角地球一键中英切换。
- 哑光奶白纸纹、暖黄大色块、番茄红。底栏金额 #B72F23，标签及箭头 #655748。Logo 拼写 FoodBudies（一个 D）。尽量只呈现必要信息。
- 菜品有独立加减、餐品和饮品筛选；社区及我的搭饭切换不丢购物篮。预付规则可从底栏的“预付”打开。

二、配送和付款
- 一趟固定配送成本 50 美元，同一校园班次的已确认席位共同平摊；至少 10 人起送，商品价格单独计算。预收每人 5 美元配送费。
- 截单实际配送按整数美分均摊，使各人实付合计严格等于 5000 美分；多余预付退至饭搭子余额，未成团或取消按支付来源退回。正式支付需要服务端支付回调、幂等及对账。
- 例：20 人实摊 $2.50，$5 盒饭预付 $10，结算 $7.50，退款余额 $2.50。22 人预估约 $2.27，25 人则 $2。邀请面板支持复制链接、二维码、系统分享及社交应用入口。

三、社区与个人设置
- 唠唠底部语音、输入、发送、表情、相机；顶部只保留两个社区标签。支持图片、视频、评论、点赞及关联菜品。
- 闲置底部固定“发闲置”。一帖内多件物品，每件名称、价格和可选照片，按物品询问。保留老帖子。
- 提醒大厅用于管理员发布到餐通知，学生发言、回复和发图片；订单顶部显示饭搭子余额，订单和提醒大厅按班次关联。
- 个人设置：编辑昵称、换/移除头像；搭搭的造型（原味、青芽、小厨），保存后顶部与问答同步；我的帖子、我赞过的，可点回原帖、评论和撤赞。用户资料、帖子归属和点赞按稳定账号 ID 区分。
- Web 参考实现提供可运行 demo、模拟支付/余额逻辑及接口示例。SwiftUI 包为 iOS 接入示例。真实生产支付和实时数据需由现有 App 服务接管。

四、在线资料
- 实际操作：https://foodbudies-app-handoff.browndrift16.chatgpt.site/app.html
- 完整产品规则：https://foodbudies-app-handoff.browndrift16.chatgpt.site/docs/implementation.txt
- 交互验收表：https://foodbudies-app-handoff.browndrift16.chatgpt.site/docs/acceptance.txt
- Web 接入：https://foodbudies-app-handoff.browndrift16.chatgpt.site/docs/reference.txt
- iOS 接入：https://foodbudies-app-handoff.browndrift16.chatgpt.site/docs/ios.txt
- 源码文件索引：https://foodbudies-app-handoff.browndrift16.chatgpt.site/source.html
- 精简交接 ZIP：https://foodbudies-app-handoff.browndrift16.chatgpt.site/FoodBudies-Developer-Kit.zip

请先查看以上原型及交互验收，沿用现有 App 的框架和业务服务，按界面行为落地；不要改变已经确认的命名、配色、导航与结算规则。

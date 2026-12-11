# FoodBudies 饭搭子

校园拼餐 App：每天上午 9 点（美国中部时间）截单，10 人起送，全趟 $50 配送费由所有人平摊，多付的部分退入饭搭子余额。还有社区（唠唠、闲置）和提醒大厅（到餐通知）。

- **部署与上架步骤**：[docs/上架交接说明.md](docs/上架交接说明.md)
- **后端**：[backend/](backend/)（Cloudflare Workers + D1 + R2 + Stripe）
- **iOS App**：[ios/](ios/)（SwiftUI，iOS 16+，用 XcodeGen 生成工程）
- **原始设计交接包**：[handoff/](handoff/)

```bash
cd backend && npm install && npm test   # 后端测试
cd ios && xcodegen && open FoodBudies.xcodeproj
```

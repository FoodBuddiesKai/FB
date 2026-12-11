# 提醒大厅

在「我的搭饭 → 提醒大厅」进入当日班次的校园群聊。文字、图片、到餐通知和对通知的回复按发送时间排在同一条对话里。自己的气泡靠右，其他发送者靠左。同一人连续发言只显示一次头像和名字，相隔至少五分钟会再次显示时间。时间使用 America/Chicago。

底栏依次为输入框、发送、相机。右侧相机可选择一张图片，支持单独发送或配文字。发送前可点缩略图旁的 × 移除。点收到的图片可放大查看。点有名字的同学头像或姓名可在输入框插入 @姓名，提及保存在消息正文里。

管理员通过小喇叭填写取餐点和通知。到餐气泡保留取餐点和管理员身份。点气泡内的回复箭头可引用通知，点输入框上方的 × 返回普通发言。输入框始终在底部；向上滚动可按每批四十条查看更早消息。语言切换保留输入框、光标和当前阅读位置。当前班次内切换标签会保留草稿，重新打开页面可读到已发送的消息。

## 本机试用

初始有小禾和小林的两条「示例」消息。点提醒大厅标签右侧的小喇叭会显示「模拟到餐通知」，发布后的通知显示成管理员发给自己的消息。演示里的「我」可以发言、发图和回复。存储按校园、班次、明州日期区分，每次消息有独立操作编号。图片字节与文字记录分开保存。持久存储可用时，刷新仍能看到原记录与图片；禁用存储时使用本次会话内存。演示不会发送系统通知、短信或社交平台消息。

## 共享测试接口

提供 `GET /api/runs/umn-afternoon/reminders?campus=umn&day=YYYY-MM-DD`，以及同路径的 `POST`。日期是取餐班次在明州的服务日。接口要求经过验证的登录身份，写入验证同源请求。共享测试 Worker 通过环境变量 `REMINDER_ADMIN_IDS` 配置逗号分隔的可信管理员账号 ID。生产对接应使用现有 App 的校区权限和服务端角色，宿主适配器可提供经过验证的展示名和同源头像。参考 Worker 使用「同学」或「管理员」作为公共显示名，另返回 `authorKey` 以区分同名账号；该键只在本校本班次的当天有效。

| POST 的 kind | 字段 | 可执行者 |
|---|---|---|
| `arrival` | `operationId`、`pickup`（1–80 字符）、`text`（1–240 字符） | 有本班次发布权限的管理员 |
| `message` | `operationId`、`text`（最多 300 字符）、可选 `photo`，文字与图片至少有一项 | 有发言权限的在校账号 |
| `reply` | `operationId`、`noticeId`、`text`（1–300 字符） | 有发言权限的在校账号 |

`operationId` 是客户端生成的 UUID。网络超时后，使用同一编号及相同内容重试。编辑内容后换用新编号。角色、作者、时间和所属班次均由后端校验，前端按钮可见性只控制界面。

查询或成功写入均返回当前班次快照。下例演示一个通知、一条独立发言，时间字段使用 Unix 毫秒。

```json
{
  "viewer": {"canPostArrival": false, "canReply": true},
  "notices": [{
    "id": "78b8c820-79d3-4452-9b8d-474f6506d5f6", "authorRole": "admin", "authorName": "管理员",
    "pickup": "Coffman 南门", "text": "餐已送到，请来取餐。",
    "createdAt": 1797024600000, "isMine": false, "authorKey": "78b8c820-79d3-4452-9b8d-474f6506d5f6", "replies": []
  }],
  "messages": [{
    "id": "d07e5666-214a-42c7-8a7d-254f5413aa68", "authorRole": "student", "authorName": "同学",
    "text": "我来取餐。", "createdAt": 1797024660000, "isMine": true, "authorKey": "d07e5666-214a-42c7-8a7d-254f5413aa68"
  }]
}
```

图片在选择后由浏览器缩放到最长边 1,280 像素，重编码为最多 350 KiB 的 JPEG。发送仅使用 `{mime:"image/jpeg",data:"<base64>"}`。共享快照中的图片消息返回 `hasPhoto: true` 和同源 `photoURL`。图片字节按需读取，访问权限与本班次群聊相同。完整协议见 [REMINDER-PHOTOS.md](REMINDER-PHOTOS.md)。

## 接入现有 App

在页面脚本前注册 `window.FoodBudiesReminderAdapter`，即可复用宿主消息服务。未注册适配器时，共享模式直接使用上面的 Worker 接口。身份不足或服务异常时显示对应状态，并提供刷新操作。

| 方法 | 行为 |
|---|---|
| `getSnapshot(scope)` | 返回快照 Promise。scope 包含 campus、runId、day。 |
| `postArrival(scope, {operationId,pickup,text})` | 后端核验管理员权限并发布。 |
| `postMessage(scope, {operationId,text,photo?})` | 向当前群聊发送文字或一张图。 |
| `postReply(scope, {operationId,noticeId,text})` | 校验目标通知归属同一班次后回复。 |
| `subscribe(scope, onChange)` | 选做。收到更新时调用 onChange，返回取消订阅函数。 |

写入成功直接更新页面。打开大厅时只订阅当前班次，可见期间每 5 秒补查；离开停止订阅。请求 `401/403/404/409` 分别提示登录、权限、目标失效或操作冲突。每条发言的显示内容以纯文本渲染，切换中英文保留原姓名、地点和用户消息。

若同一毫秒有多条事件，宿主可返回在该班次内递增的 `sequence`。宿主可选传入同源 `avatarURL`，无头像时界面使用姓名首字。

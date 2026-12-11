# 提醒大厅群聊图片

普通群消息可发一张照片，可附 300 个字符以内的说明。文字消息、管理员到餐通知、通知专属回复沿用原有格式。在本地应用服务器之前，按顺序执行 `drizzle/0002_reminder_hall.sql` 和 `drizzle/0003_reminder_photos.sql`。第二个迁移为已有条目增加一个可空 BLOB，旧消息继续可读、可重试。

## 发送

沿用 `POST /api/runs/umn-afternoon/reminders?campus=umn&day=YYYY-MM-DD`，使用同源认证和 `application/json`。客户端把选中的照片按实际方向绘制到画布，缩放到最长边 1280 px 以内，再编码为不超过 350 KiB 的 JPEG。

```json
{
  "operationId": "543cd970-80b3-4eb3-9aea-3ba6a047fa78",
  "kind": "message",
  "text": "取餐桌在这里",
  "photo": { "mime": "image/jpeg", "data": "<JPEG 字节的标准 base64>" }
}
```

`photo.data` 仅含带标准补位的 base64 字符串。只发照片时，`text` 可以留空或省略。服务端会限制请求流大小，检查 JPEG 起始标记、帧尺寸、扫描段与结尾，接受最长边不超过 2048 px 的 8 位 JPEG，解码后的文件最多 358400 字节。用户主动发送时才提交包含照片的数据。

消息和照片用同一行写入。使用同一个操作 ID 重试相同内容，只会留下一条消息。相同操作 ID 改了照片、说明、回复对象或消息类型时，接口返回 409。调用方应保留同一次提交已经编码的图像字节用于重试。

## 查看

列表只在有照片的消息上返回 `hasPhoto: true` 和 `photoURL`。示例路径如下。

```text
/api/runs/umn-afternoon/reminders/photo?campus=umn&day=YYYY-MM-DD&id=<消息 UUID>
```

用同源 `GET` 读取图像。验权沿用大厅的认证身份，查找键包含校园、趟次、服务日和消息 ID。成功响应使用 `image/jpeg`、`Cache-Control: private, no-store`、`X-Content-Type-Options: nosniff`、`Cross-Origin-Resource-Policy: same-origin`。快照保持轻量，滚动列表或轮询时无需重复传输图片。

每条消息、通知和回复的 `sequence` 表示它在当前大厅的写入顺序，从 1 起。相同毫秒写入的不同类型消息也能稳定排列。每个条目都带有 `authorKey`。同一个账号在同一个校园、趟次和服务日内使用同一个键。界面可以据此合并连续气泡，两个都显示「同学」的用户仍有各自的身份色块。键取该作者在本大厅首次公开的条目 UUID。客户端仅在当前大厅内比较它。

| HTTP 状态 | 操作结果 |
| --- | --- |
| 400 | 日期无效、字段或图片无效、解码后文件超限。 |
| 401 | 需要登录。 |
| 403 | 写入来源与服务不同源，或普通账号试图发布管理员通知。 |
| 404 | 指定校园、趟次、日期或消息范围内找不到图片。 |
| 405 | 照片读取地址只接受 GET。 |
| 409 | 已提交的操作 ID 对应不同内容。 |
| 413 | 请求体超过传输上限。 |
| 415 | 写入内容类型与 JSON 接口不符。 |

`node --test tests/reminder-worker.test.mjs` 覆盖旧数据迁移、跨用户读图、越界范围、非图片和超限输入、操作重试与作者分组。

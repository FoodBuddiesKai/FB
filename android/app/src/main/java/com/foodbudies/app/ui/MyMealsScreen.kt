package com.foodbudies.app.ui

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Photo
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.foodbudies.app.Api
import com.foodbudies.app.ApiException
import com.foodbudies.app.AppState
import com.foodbudies.app.BlockList
import com.foodbudies.app.BlockedUser
import com.foodbudies.app.BuildConfig
import com.foodbudies.app.Catalog
import com.foodbudies.app.HallMessage
import com.foodbudies.app.HallSnapshot
import com.foodbudies.app.ImageTools
import com.foodbudies.app.R
import com.foodbudies.app.Report
import com.foodbudies.app.ReportList
import com.foodbudies.app.body
import com.foodbudies.app.money
import com.foodbudies.app.newOperationId
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject

@Composable
fun MyMealsScreen(state: AppState) {
    var section by remember { mutableStateOf(0) }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("订单", "提醒大厅", "我的").forEachIndexed { i, title ->
                FilterChip(selected = section == i, onClick = { section = i }, label = { Text(title) },
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Palette.tomato, selectedLabelColor = Color.White))
            }
        }
        if (!state.signedIn) {
            Column(Modifier.fillMaxSize().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                Image(painterResource(R.drawable.bao_sprout), null, Modifier.size(110.dp))
                Text("登录后查看订单、钱包和到餐提醒", color = Palette.umber, modifier = Modifier.padding(12.dp))
                Button({ state.requireSignIn {} }, colors = tomatoButton) { Text("登录") }
                Spacer(Modifier.height(16.dp))
                LegalLinks()
            }
            return@Column
        }
        when (section) {
            0 -> OrdersSection(state)
            1 -> HallSection(state)
            else -> ProfileSection(state)
        }
    }
}

@Composable
private fun OrdersSection(state: AppState) {
    var showOrder by remember { mutableStateOf(false) }
    val run = state.run
    Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Card(Modifier.fillMaxWidth().clickable(enabled = run?.joined == true) { showOrder = true }) {
            SectionTitle("今天的订单")
            if (run?.joined == true) {
                val q = run.quantities ?: emptyList()
                Text(Catalog.items.withIndex().filter { q.getOrElse(it.index) { 0 } > 0 }.joinToString("、") { "${it.value.name} ×${q[it.index]}" })
                Text("取餐点：${Catalog.stops.getOrElse(run.stop ?: 0) { "" }}", color = Palette.umber, fontSize = 13.sp)
                Text("点击查看详情 / 退出本趟", color = Palette.tomato, fontSize = 13.sp, modifier = Modifier.padding(top = 4.dp))
            } else Text("还没有加入今天的饭局，去「搭」选餐吧。", color = Palette.umber)
        }
        Card(Modifier.fillMaxWidth()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                SectionTitle("钱包"); Spacer(Modifier.weight(1f))
                Text(money(run?.wallet?.balanceCents ?: 0), color = Palette.tomato, fontWeight = FontWeight.Bold, fontSize = 22.sp)
            }
            Text("成团后多付的运费会退回钱包，下次预付自动抵扣。", fontSize = 12.sp, color = Palette.umber)
            val entries = run?.wallet?.entries.orEmpty()
            if (entries.isNotEmpty()) HorizontalDivider(Modifier.padding(vertical = 8.dp), color = Palette.line)
            entries.take(30).forEach { e ->
                Row(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                    Text("${e.day} · ${ledgerKind(e.kind)}", Modifier.weight(1f), fontSize = 13.sp)
                    Text((if (e.deltaCents > 0) "+" else "") + money(e.deltaCents), fontSize = 13.sp, color = if (e.deltaCents >= 0) Palette.tomato else Palette.ink)
                }
            }
        }
    }
    if (showOrder) OrderSheet(state) { showOrder = false }
}

private fun ledgerKind(kind: String) = when (kind) {
    "prepay" -> "预付"; "edit" -> "修改订单"; "withdraw" -> "退出退回"; "settled" -> "运费结算退回"; "cancelled" -> "取消退回"; else -> kind
}

@Composable
private fun HallSection(state: AppState) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var snapshot by remember { mutableStateOf<HallSnapshot?>(null) }
    var text by remember { mutableStateOf("") }
    var photo by remember { mutableStateOf<Uri?>(null) }
    var replyTo by remember { mutableStateOf<HallMessage?>(null) }
    var announcing by remember { mutableStateOf(false) }
    var reporting by remember { mutableStateOf<String?>(null) }
    val day = state.run?.day
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { photo = it ?: photo }
    LaunchedEffect(day) {
        while (day != null) {
            runCatching { snapshot = Api.get("/api/runs/${Catalog.RUN_ID}/reminders", mapOf("campus" to Catalog.CAMPUS, "day" to day)) }
            delay(5_000)
        }
    }
    suspend fun send(kind: String, message: String, jpeg: Uri? = null, pickup: String? = null): Boolean = try {
        val encoded = jpeg?.let { ImageTools.jpegBase64(context, it, maxPixel = 1200) }
        snapshot = Api.send("POST", "/api/runs/${Catalog.RUN_ID}/reminders", body {
            put("kind", kind); put("operationId", newOperationId()); put("text", message)
            encoded?.let { putJsonObject("photo") { put("mime", "image/jpeg"); put("data", it) } }
            if (kind == "reply") replyTo?.let { put("noticeId", it.id) }
            pickup?.let { put("pickup", it) }
        }, mapOf("campus" to Catalog.CAMPUS, "day" to day!!))
        true
    } catch (e: ApiException) { state.message = e.friendly; false } catch (e: Exception) { state.message = "图片无法使用，请换一张。"; false }

    Column(Modifier.fillMaxSize().imePadding()) {
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { Text("到餐通知和取餐提醒都在这里。管理员会在送达时发「到啦」通知。", fontSize = 12.sp, color = Palette.umber) }
            if (snapshot?.viewer?.canPostArrival == true) item {
                Button({ announcing = true }, colors = tomatoButton) { Text("发布到餐通知") }
            }
            items(snapshot?.notices.orEmpty(), key = { "n" + it.id }) { notice ->
                Card(Modifier.fillMaxWidth()) {
                    Text("📣 " + (notice.pickup ?: "到餐通知"), fontWeight = FontWeight.Bold, color = Palette.tomato)
                    Text(notice.text)
                    Text(campusTime(notice.createdAt, "HH:mm") + " · " + notice.authorName, fontSize = 12.sp, color = Palette.umber)
                    notice.replies.orEmpty().forEach { r -> Text("↳ ${r.authorName}：${r.text}", fontSize = 13.sp, modifier = Modifier.padding(top = 4.dp)) }
                    if (snapshot?.viewer?.canReply == true) TextButton({ replyTo = notice }) { Text("回复") }
                }
            }
            items(snapshot?.messages.orEmpty(), key = { "m" + it.id }) { m -> HallBubble(m, onReport = { reporting = m.id }) }
        }
        replyTo?.let { Row(Modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("回复：${it.text.take(20)}", Modifier.weight(1f), fontSize = 12.sp, color = Palette.umber); TextButton({ replyTo = null }) { Text("取消") }
        } }
        photo?.let { Box(Modifier.padding(horizontal = 12.dp)) { AsyncImage(it, null, Modifier.size(72.dp).clip(RoundedCornerShape(8.dp)), contentScale = ContentScale.Crop) } }
        Row(Modifier.fillMaxWidth().background(Palette.card).padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (replyTo == null) IconButton({ picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }) { Icon(Icons.Default.Photo, "照片", tint = Palette.umber) }
            OutlinedTextField(text, { text = it.take(300) }, Modifier.weight(1f), placeholder = { Text("在大厅里说点什么…") }, maxLines = 3)
            IconButton(enabled = day != null && (text.isNotBlank() || photo != null), onClick = {
                scope.launch {
                    val kind = if (replyTo != null) "reply" else "message"
                    if (send(kind, text.trim(), if (kind == "message") photo else null)) { text = ""; photo = null; replyTo = null }
                }
            }) { Icon(Icons.AutoMirrored.Filled.Send, "发送", tint = Palette.tomato) }
        }
    }
    if (announcing) ArrivalDialog(onDismiss = { announcing = false }) { pickup, message -> scope.launch { if (send("arrival", message, pickup = pickup)) announcing = false } }
    reporting?.let { ReportSheet(state, "hall", it) { reporting = null } }
}

@Composable
private fun HallBubble(m: HallMessage, onReport: () -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = if (m.isMine) Arrangement.End else Arrangement.Start) {
        if (!m.isMine) Avatar(m.authorName, m.avatarURL, 32.dp)
        Column(Modifier.padding(horizontal = 8.dp).widthIn(max = 260.dp), horizontalAlignment = if (m.isMine) Alignment.End else Alignment.Start) {
            Text(m.authorName + " · " + campusTime(m.createdAt, "HH:mm"), fontSize = 11.sp, color = Palette.umber)
            Column(Modifier.clip(RoundedCornerShape(14.dp)).background(if (m.isMine) Palette.straw else Palette.card).padding(10.dp)) {
                if (m.photoURL != null) RemoteImage(m.photoURL, Modifier.size(180.dp).clip(RoundedCornerShape(10.dp)), authorized = true)
                if (m.text.isNotBlank()) Text(m.text)
            }
            if (!m.isMine) Text("举报", fontSize = 11.sp, color = Palette.umber, modifier = Modifier.clickable(onClick = onReport).padding(2.dp))
        }
    }
}

@Composable
private fun ArrivalDialog(onDismiss: () -> Unit, onSend: (String, String) -> Unit) {
    var pickup by remember { mutableStateOf(Catalog.stops.first()) }
    var text by remember { mutableStateOf("饭到啦，请到取餐点领取！") }
    AlertDialog(onDismiss, title = { Text("发布到餐通知") }, text = {
        Column {
            OutlinedTextField(pickup, { pickup = it.take(60) }, label = { Text("取餐地点") }, placeholder = { Text("例如 Coffman 南门") })
            OutlinedTextField(text, { text = it.take(300) }, label = { Text("通知内容") })
        }
    }, confirmButton = { TextButton({ onSend(pickup.trim(), text.trim()) }, enabled = pickup.isNotBlank() && text.isNotBlank()) { Text("发布") } },
        dismissButton = { TextButton(onDismiss) { Text("取消") } })
}

@Composable
private fun ProfileSection(state: AppState) {
    val me = state.me ?: return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var nickname by remember(me.nickname) { mutableStateOf(me.nickname) }
    var showBlocked by remember { mutableStateOf(false) }
    var showReports by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    val avatarPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) scope.launch { if (state.updateAvatar(context, uri)) state.message = "头像已更新" }
    }
    Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Card(Modifier.fillMaxWidth()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.clickable { avatarPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }) {
                    Avatar(me.displayName, me.avatarURL, 64.dp)
                }
                Column(Modifier.padding(start = 12.dp)) {
                    Text(me.displayName, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Text("点头像更换", fontSize = 12.sp, color = Palette.umber)
                }
            }
            Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(nickname, { nickname = it.take(24) }, Modifier.weight(1f), singleLine = true, label = { Text("昵称") })
                TextButton({ scope.launch { if (state.updateNickname(nickname)) state.message = "昵称已保存" } }, enabled = nickname.isNotBlank() && nickname != me.nickname) { Text("保存") }
            }
        }
        Card(Modifier.fillMaxWidth()) {
            TextButton({ showBlocked = true }) { Text("已屏蔽的用户", color = Palette.ink) }
            if (me.isAdmin) TextButton({ showReports = true }) { Text("管理：举报处理", color = Palette.tomato) }
            LegalLinks()
        }
        OutlinedButton({ state.signOut() }, Modifier.fillMaxWidth()) { Text("退出登录") }
        TextButton({ confirmDelete = true }, Modifier.fillMaxWidth()) { Text("删除账号", color = Palette.tomato) }
        Text("版本 ${BuildConfig.VERSION_NAME}", fontSize = 11.sp, color = Palette.umber, modifier = Modifier.align(Alignment.CenterHorizontally))
    }
    if (showBlocked) BlockedSheet(state) { showBlocked = false }
    if (showReports) ReportsSheet(state) { showReports = false }
    if (confirmDelete) AlertDialog({ confirmDelete = false }, title = { Text("删除账号？") },
        text = { Text("你的昵称、头像和登录信息会被删除，发过的内容会匿名化。此操作无法撤销。") },
        confirmButton = { TextButton({ confirmDelete = false; scope.launch { if (state.deleteAccount()) state.message = "账号已删除" } }) { Text("删除", color = Palette.tomato) } },
        dismissButton = { TextButton({ confirmDelete = false }) { Text("取消") } })
}

@Composable
private fun LegalLinks() {
    val context = LocalContext.current
    Row {
        TextButton({ openWeb(context, "/terms") }) { Text("用户协议", fontSize = 13.sp) }
        TextButton({ openWeb(context, "/privacy") }) { Text("隐私政策", fontSize = 13.sp) }
        TextButton({ openWeb(context, "/support") }) { Text("联系客服", fontSize = 13.sp) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BlockedSheet(state: AppState, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    val users = remember { mutableStateListOf<BlockedUser>() }
    LaunchedEffect(Unit) { runCatching { users.addAll(Api.get<BlockList>("/api/blocks").users) } }
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = Palette.cream) {
        Column(Modifier.padding(20.dp).padding(bottom = 20.dp)) {
            SectionTitle("已屏蔽的用户")
            if (users.isEmpty()) Text("没有屏蔽任何人。", color = Palette.umber)
            users.toList().forEach { u ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(u.name.ifEmpty { "饭搭子" }, Modifier.weight(1f))
                    TextButton({ scope.launch { try { Api.raw("DELETE", "/api/blocks/${u.id}"); users.remove(u) } catch (e: ApiException) { state.message = e.friendly } } }) { Text("解除屏蔽") }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ReportsSheet(state: AppState, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    val reports = remember { mutableStateListOf<Report>() }
    LaunchedEffect(Unit) { runCatching { reports.addAll(Api.get<ReportList>("/api/reports").reports) } }
    fun resolve(r: Report, remove: Boolean) = scope.launch {
        try { Api.raw("POST", "/api/reports/${r.id}", body = body { put("remove", remove) }.toString()); reports.remove(r) } catch (e: ApiException) { state.message = e.friendly }
    }
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = Palette.cream) {
        Column(Modifier.padding(20.dp).padding(bottom = 20.dp).verticalScroll(rememberScrollState())) {
            SectionTitle("待处理举报")
            if (reports.isEmpty()) Text("没有待处理的举报。", color = Palette.umber)
            reports.toList().forEach { r ->
                Card(Modifier.fillMaxWidth().padding(bottom = 8.dp)) {
                    Text("${r.target_type} · ${r.reason}", fontWeight = FontWeight.SemiBold)
                    Text(r.target_id, fontSize = 11.sp, color = Palette.umber)
                    Row {
                        TextButton({ resolve(r, true) }) { Text(if (r.target_type == "user") "封禁用户" else "删除内容", color = Palette.tomato) }
                        TextButton({ resolve(r, false) }) { Text("忽略") }
                    }
                }
            }
        }
    }
}

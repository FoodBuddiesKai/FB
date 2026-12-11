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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ChatBubbleOutline
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.filled.Photo
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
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
import androidx.compose.material3.rememberModalBottomSheetState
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.foodbudies.app.Api
import com.foodbudies.app.ApiException
import com.foodbudies.app.AppState
import com.foodbudies.app.Catalog
import com.foodbudies.app.Comment
import com.foodbudies.app.CommentList
import com.foodbudies.app.ImageTools
import com.foodbudies.app.Post
import com.foodbudies.app.PostEnvelope
import com.foodbudies.app.PostList
import com.foodbudies.app.R
import com.foodbudies.app.body
import com.foodbudies.app.money
import com.foodbudies.app.newOperationId
import kotlinx.coroutines.launch
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

@Composable
fun CommunityScreen(state: AppState) {
    var market by remember { mutableStateOf(false) }
    val posts = remember { mutableStateListOf<Post>() }
    var loaded by remember { mutableStateOf(false) }
    var opened by remember { mutableStateOf<Post?>(null) }
    var composing by remember { mutableStateOf(false) }
    var reload by remember { mutableStateOf(0) }
    val day = state.run?.day
    val signedIn = state.signedIn
    LaunchedEffect(market, day, reload, signedIn) {
        if (!market && day == null) return@LaunchedEffect
        try {
            val query = if (market) mapOf("topic" to "secondhand") else mapOf("topic" to "meal", "day" to day!!)
            val list: PostList = Api.get("/api/posts", query)
            posts.clear(); posts.addAll(list.posts)
        } catch (e: ApiException) { state.message = e.friendly }
        loaded = true
    }
    Box(Modifier.fillMaxSize()) {
        Column {
            Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("唠唠", "闲置").forEachIndexed { i, title ->
                    FilterChip(selected = market == (i == 1), onClick = { market = i == 1; loaded = false }, label = { Text(title) },
                        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Palette.tomato, selectedLabelColor = Color.White))
                }
            }
            LazyColumn(contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 90.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (market) item {
                    Image(painterResource(R.drawable.market_lamp), null, Modifier.fillMaxWidth().height(110.dp).clip(RoundedCornerShape(16.dp)), contentScale = ContentScale.Crop)
                }
                if (loaded && posts.isEmpty()) item {
                    Text(if (market) "还没有闲置，发第一份清单吧。" else "今天还没人唠，来说第一句吧。", color = Palette.umber, modifier = Modifier.padding(24.dp))
                }
                items(posts, key = { it.id }) { post ->
                    PostCard(state, post, onOpen = { opened = post }, onChanged = { updated ->
                        val i = posts.indexOfFirst { it.id == post.id }
                        if (i >= 0) { if (updated == null) posts.removeAt(i) else posts[i] = updated }
                    }, onBlocked = { reload++ })
                }
            }
        }
        ExtendedFloatingActionButton(
            onClick = { state.requireCommunityTerms { composing = true } },
            modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp), containerColor = Palette.tomato, contentColor = Color.White,
            icon = { Icon(Icons.Default.Edit, null) }, text = { Text(if (market) "发闲置" else "唠一句") },
        )
    }
    opened?.let { post ->
        PostDetailSheet(state, post, onDismiss = { opened = null; reload++ })
    }
    if (composing) {
        if (market) MarketComposer(state, onDismiss = { composing = false }, onPosted = { posts.add(0, it) })
        else TalkComposer(state, day, onDismiss = { composing = false }, onPosted = { posts.add(0, it) })
    }
}

@Composable
fun PostCard(state: AppState, post: Post, onOpen: () -> Unit, onChanged: (Post?) -> Unit, onBlocked: () -> Unit) {
    val scope = rememberCoroutineScope()
    Card(Modifier.clickable(onClick = onOpen)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Avatar(post.author.name, post.author.avatarURL, 32.dp)
            Column(Modifier.weight(1f).padding(start = 8.dp)) {
                Text(post.author.name.ifEmpty { "饭搭子" }, fontWeight = FontWeight.SemiBold)
                Text(relativeTime(post.createdAt), fontSize = 12.sp, color = Palette.umber)
            }
            PostActions(state, post, onDeleted = { onChanged(null) }, onBlocked = onBlocked)
        }
        if (post.text.isNotBlank()) Text(post.text, Modifier.padding(top = 8.dp), color = Palette.ink)
        post.photoURL?.let { RemoteImage(it, Modifier.padding(top = 8.dp).fillMaxWidth().height(200.dp).clip(RoundedCornerShape(12.dp))) }
        Catalog.item(post.productId)?.let { dish ->
            Row(Modifier.padding(top = 8.dp).clip(RoundedCornerShape(10.dp)).background(Palette.cream).padding(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Image(painterResource(dish.image), null, Modifier.size(32.dp).clip(RoundedCornerShape(6.dp)), contentScale = ContentScale.Crop)
                Text("  ${dish.name} · ${money(dish.priceCents)}", fontSize = 13.sp)
            }
        }
        post.items?.let { items ->
            Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items.forEach { item ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        RemoteImage(item.photoURL, Modifier.size(48.dp).clip(RoundedCornerShape(8.dp)))
                        Text(item.name, Modifier.weight(1f).padding(horizontal = 8.dp))
                        Text(if (item.priceCents == 0) "免费" else money(item.priceCents), color = Palette.tomato, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
        Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = {
                state.requireSignIn {
                    scope.launch {
                        try { onChanged(Api.send<PostEnvelope>("PUT", "/api/posts/${post.id}/like", body { put("liked", !post.liked) }).post) }
                        catch (e: ApiException) { state.message = e.friendly }
                    }
                }
            }) { Icon(if (post.liked) Icons.Default.Favorite else Icons.Default.FavoriteBorder, "赞", tint = Palette.tomato) }
            Text("${post.likeCount}")
            Spacer(Modifier.width(16.dp))
            Icon(Icons.Default.ChatBubbleOutline, "评论", tint = Palette.umber, modifier = Modifier.size(20.dp))
            Text("  ${post.commentCount}")
        }
    }
}

@Composable
fun PostActions(state: AppState, post: Post, onDeleted: () -> Unit, onBlocked: () -> Unit) {
    val scope = rememberCoroutineScope()
    var open by remember { mutableStateOf(false) }
    var reporting by remember { mutableStateOf(false) }
    var confirmBlock by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    Box {
        IconButton({ open = true }) { Icon(Icons.Default.MoreHoriz, "更多操作") }
        DropdownMenu(open, { open = false }) {
            if (post.owned) DropdownMenuItem({ Text("删除") }, { open = false; confirmDelete = true })
            else {
                DropdownMenuItem({ Text("举报") }, { open = false; state.requireSignIn { reporting = true } })
                DropdownMenuItem({ Text("屏蔽此用户") }, { open = false; state.requireSignIn { confirmBlock = true } })
            }
        }
    }
    if (reporting) ReportSheet(state, "post", post.id) { reporting = false }
    if (confirmBlock) AlertDialog({ confirmBlock = false }, title = { Text("屏蔽 ${post.author.name}？") }, text = { Text("屏蔽后将不再看到 TA 的内容。") },
        confirmButton = { TextButton({
            confirmBlock = false
            scope.launch {
                try { Api.raw("POST", "/api/blocks", body = body { put("userId", post.authorId) }.toString()); state.message = "已屏蔽"; onBlocked() }
                catch (e: ApiException) { state.message = e.friendly }
            }
        }) { Text("屏蔽", color = Palette.tomato) } }, dismissButton = { TextButton({ confirmBlock = false }) { Text("取消") } })
    if (confirmDelete) AlertDialog({ confirmDelete = false }, title = { Text("删除这条帖子？") },
        confirmButton = { TextButton({
            confirmDelete = false
            scope.launch { try { Api.raw("DELETE", "/api/posts/${post.id}"); onDeleted() } catch (e: ApiException) { state.message = e.friendly } }
        }) { Text("删除", color = Palette.tomato) } }, dismissButton = { TextButton({ confirmDelete = false }) { Text("取消") } })
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReportSheet(state: AppState, type: String, id: String, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = Palette.cream) {
        Column(Modifier.padding(20.dp).padding(bottom = 20.dp)) {
            SectionTitle("举报")
            listOf("垃圾广告", "骚扰或仇恨", "色情或暴力", "诈骗", "其他").forEach { reason ->
                TextButton(onClick = {
                    scope.launch {
                        try {
                            Api.raw("POST", "/api/reports", body = body { put("targetType", type); put("targetId", id); put("reason", reason) }.toString())
                            state.message = "已收到举报，我们会在 24 小时内处理。"
                        } catch (e: ApiException) { state.message = e.friendly }
                        onDismiss()
                    }
                }, modifier = Modifier.fillMaxWidth()) { Text(reason, color = Palette.ink, modifier = Modifier.fillMaxWidth()) }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PostDetailSheet(state: AppState, initial: Post, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var post by remember { mutableStateOf(initial) }
    val comments = remember { mutableStateListOf<Comment>() }
    var text by remember { mutableStateOf("") }
    var askingItem by remember { mutableStateOf<String?>(null) }
    var reportingComment by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(initial.id) {
        try {
            post = Api.get<PostEnvelope>("/api/posts/${initial.id}").post
            comments.clear(); comments.addAll(Api.get<CommentList>("/api/posts/${initial.id}/comments").comments)
        } catch (e: ApiException) { state.message = e.friendly }
    }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Palette.cream) {
        Column(Modifier.fillMaxSize().imePadding()) {
            LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item { PostCard(state, post, onOpen = {}, onChanged = { if (it == null) onDismiss() else post = it }, onBlocked = onDismiss) }
                post.items?.takeIf { it.isNotEmpty() }?.let { items ->
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("问这件：", color = Palette.umber, modifier = Modifier.align(Alignment.CenterVertically))
                            items.take(4).forEach { item ->
                                FilterChip(askingItem == item.id, { askingItem = if (askingItem == item.id) null else item.id }, { Text(item.name, maxLines = 1) })
                            }
                        }
                    }
                }
                item { HorizontalDivider(color = Palette.line) }
                items(comments, key = { it.id }) { c ->
                    Row {
                        Avatar(c.author.name, c.author.avatarURL, 30.dp)
                        Column(Modifier.weight(1f).padding(start = 8.dp)) {
                            Text(c.author.name.ifEmpty { "饭搭子" } + "  · " + relativeTime(c.createdAt), fontSize = 12.sp, color = Palette.umber)
                            c.itemName?.let { Text("问：$it", fontSize = 12.sp, color = Palette.tomato) }
                            Text(c.text)
                        }
                        if (c.owned) TextButton({
                            scope.launch { try { Api.raw("DELETE", "/api/comments/${c.id}"); comments.remove(c) } catch (e: ApiException) { state.message = e.friendly } }
                        }) { Text("删除", fontSize = 12.sp, color = Palette.umber) }
                        else TextButton({ state.requireSignIn { reportingComment = c.id } }) { Text("举报", fontSize = 12.sp, color = Palette.umber) }
                    }
                }
            }
            Row(Modifier.fillMaxWidth().background(Palette.card).padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(text, { text = it.take(500) }, Modifier.weight(1f), placeholder = { Text(if (post.isMarket) "问这件 / 评论" else "说点什么…") }, maxLines = 4)
                IconButton(enabled = text.isNotBlank(), onClick = {
                    state.requireCommunityTerms {
                        scope.launch {
                            try {
                                val list: CommentList = Api.send("POST", "/api/posts/${post.id}/comments", body {
                                    put("operationId", newOperationId()); put("text", text.trim()); askingItem?.let { put("itemId", it) }
                                })
                                comments.clear(); comments.addAll(list.comments); text = ""; askingItem = null
                            } catch (e: ApiException) { state.message = e.friendly }
                        }
                    }
                }) { Icon(Icons.AutoMirrored.Filled.Send, "发送", tint = Palette.tomato) }
            }
        }
    }
    reportingComment?.let { ReportSheet(state, "comment", it) { reportingComment = null } }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TalkComposer(state: AppState, day: String?, onDismiss: () -> Unit, onPosted: (Post) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf("") }
    var photo by remember { mutableStateOf<Uri?>(null) }
    var dish by remember { mutableStateOf<String?>(null) }
    var dishMenu by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { photo = it ?: photo }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Palette.cream) {
        Column(Modifier.padding(20.dp).imePadding().verticalScroll(rememberScrollState())) {
            SectionTitle("唠一句")
            OutlinedTextField(text, { text = it.take(500) }, Modifier.fillMaxWidth().height(140.dp), placeholder = { Text("今天吃啥？想拼哪个？") })
            photo?.let { AsyncImage(it, null, Modifier.padding(top = 8.dp).fillMaxWidth().height(180.dp).clip(RoundedCornerShape(12.dp)), contentScale = ContentScale.Crop) }
            Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton({ picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }) { Icon(Icons.Default.Photo, null); Text(" 照片") }
                Box {
                    OutlinedButton({ dishMenu = true }) { Text(Catalog.item(dish)?.name?.take(12) ?: "关联餐品") }
                    DropdownMenu(dishMenu, { dishMenu = false }) {
                        DropdownMenuItem({ Text("不关联") }, { dish = null; dishMenu = false })
                        Catalog.items.forEach { item -> DropdownMenuItem({ Text(item.name) }, { dish = item.id; dishMenu = false }) }
                    }
                }
            }
            Button(
                onClick = {
                    sending = true
                    scope.launch {
                        try {
                            val encoded = photo?.let { ImageTools.jpegBase64(context, it) }
                            val post = Api.send<PostEnvelope>("POST", "/api/posts", body {
                                put("topic", "meal"); put("day", day ?: ""); put("operationId", newOperationId()); put("text", text.trim())
                                dish?.let { put("productId", it) }; encoded?.let { put("photo", it) }
                            }).post
                            onPosted(post); onDismiss()
                        } catch (e: ApiException) { state.message = e.friendly } catch (e: Exception) { state.message = errorPhoto() }
                        sending = false
                    }
                },
                enabled = !sending && day != null && (text.isNotBlank() || photo != null),
                modifier = Modifier.fillMaxWidth().padding(top = 16.dp).height(50.dp), colors = tomatoButton, shape = RoundedCornerShape(14.dp),
            ) { Text(if (sending) "发送中…" else "发布", fontWeight = FontWeight.Bold) }
        }
    }
}

private fun errorPhoto() = "图片无法使用，请换一张。"

private class DraftItem(name: String = "", price: String = "", photo: Uri? = null) {
    var name by mutableStateOf(name)
    var price by mutableStateOf(price)
    var photo by mutableStateOf(photo)
    val id = newOperationId()
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MarketComposer(state: AppState, onDismiss: () -> Unit, onPosted: (Post) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val drafts = remember { mutableStateListOf(DraftItem()) }
    var note by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var pickingFor by remember { mutableStateOf<DraftItem?>(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> pickingFor?.let { if (uri != null) it.photo = uri }; pickingFor = null }
    fun cents(text: String) = text.toDoubleOrNull()?.let { (it * 100).toInt() }
    val valid = drafts.isNotEmpty() && drafts.all { it.name.isNotBlank() && cents(it.price)?.let { c -> c in 0..1_000_000 } == true }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Palette.cream) {
        Column(Modifier.padding(20.dp).imePadding().verticalScroll(rememberScrollState())) {
            SectionTitle("发闲置")
            drafts.forEachIndexed { i, d ->
                Card(Modifier.padding(bottom = 8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(64.dp).clip(RoundedCornerShape(8.dp)).background(Palette.line).clickable {
                            pickingFor = d; picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                        }, contentAlignment = Alignment.Center) {
                            if (d.photo != null) AsyncImage(d.photo, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) else Icon(Icons.Default.Photo, "添加照片", tint = Palette.umber)
                        }
                        Column(Modifier.weight(1f).padding(horizontal = 8.dp)) {
                            OutlinedTextField(d.name, { d.name = it.take(40) }, singleLine = true, placeholder = { Text("物品名称") })
                            OutlinedTextField(d.price, { d.price = it.filter { c -> c.isDigit() || c == '.' }.take(8) }, singleLine = true,
                                placeholder = { Text("价格 $（0 = 免费）") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                        }
                        if (drafts.size > 1) IconButton({ drafts.removeAt(i) }) { Icon(Icons.Default.Close, "移除") }
                    }
                }
            }
            if (drafts.size < 20) TextButton({ drafts.add(DraftItem()) }) { Icon(Icons.Default.Add, null); Text(" 再加一件") }
            OutlinedTextField(note, { note = it.take(500) }, Modifier.fillMaxWidth(), placeholder = { Text("补充说明（取货地点、时间等）") })
            Text("闲置交易由同学之间自行完成，FoodBudies 不参与、不担保。", fontSize = 12.sp, color = Palette.umber, modifier = Modifier.padding(top = 6.dp))
            Button(
                onClick = {
                    sending = true
                    scope.launch {
                        try {
                            val photos = drafts.map { d -> d.photo?.let { ImageTools.jpegBase64(context, it, maxPixel = 1200) } }
                            val post = Api.send<PostEnvelope>("POST", "/api/posts", body {
                                put("topic", "secondhand"); put("operationId", newOperationId()); put("text", note.trim())
                                putJsonArray("items") {
                                    drafts.forEachIndexed { i, d ->
                                        addJsonObject {
                                            put("id", d.id); put("name", d.name.trim()); put("priceCents", cents(d.price) ?: 0)
                                            photos[i]?.let { put("photo", it) }
                                        }
                                    }
                                }
                            }).post
                            onPosted(post); onDismiss()
                        } catch (e: ApiException) { state.message = e.friendly } catch (e: Exception) { state.message = errorPhoto() }
                        sending = false
                    }
                },
                enabled = !sending && valid, modifier = Modifier.fillMaxWidth().padding(top = 16.dp).height(50.dp), colors = tomatoButton, shape = RoundedCornerShape(14.dp),
            ) { Text(if (sending) "发送中…" else "发布", fontWeight = FontWeight.Bold) }
        }
    }
}

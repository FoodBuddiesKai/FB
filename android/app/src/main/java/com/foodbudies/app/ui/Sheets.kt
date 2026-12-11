package com.foodbudies.app.ui

import android.content.Context
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.foodbudies.app.Api
import com.foodbudies.app.AppState
import com.foodbudies.app.R
import kotlinx.coroutines.launch

fun openWeb(context: Context, path: String) =
    CustomTabsIntent.Builder().build().launchUrl(context, Uri.parse(Api.baseUrl + path))

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SignInAndTermsSheets(state: AppState) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    state.pendingSignIn?.let { action ->
        var working by remember { mutableStateOf(false) }
        ModalBottomSheet(onDismissRequest = { state.pendingSignIn = null }, containerColor = Palette.cream) {
            Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Image(painterResource(R.drawable.bao_chef), null, Modifier.size(96.dp))
                Text("登录饭搭子", fontWeight = FontWeight.Bold, fontSize = 22.sp)
                Text("登录后即可预付拼饭、发帖和查看到餐通知。", color = Palette.umber, textAlign = TextAlign.Center, modifier = Modifier.padding(8.dp))
                Button(
                    onClick = {
                        working = true
                        scope.launch {
                            val ok = state.signInWithGoogle(context)
                            working = false
                            if (ok) { state.pendingSignIn = null; action() }
                        }
                    },
                    enabled = !working, modifier = Modifier.fillMaxWidth().height(52.dp), colors = tomatoButton, shape = RoundedCornerShape(14.dp),
                ) { Text(if (working) "登录中…" else "使用 Google 账号登录", fontWeight = FontWeight.Bold) }
                Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("登录即表示同意", fontSize = 12.sp, color = Palette.umber)
                    TextButton({ openWeb(context, "/terms") }) { Text("用户协议", fontSize = 12.sp) }
                    Text("和", fontSize = 12.sp, color = Palette.umber)
                    TextButton({ openWeb(context, "/privacy") }) { Text("隐私政策", fontSize = 12.sp) }
                }
                TextButton({ state.pendingSignIn = null }) { Text("先逛逛", color = Palette.umber) }
            }
        }
    }
    state.pendingTerms?.let { action ->
        ModalBottomSheet(onDismissRequest = { state.pendingTerms = null }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Palette.cream) {
            Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("发帖前请阅读社区规范", fontWeight = FontWeight.Bold, fontSize = 20.sp)
                Text("✋ 零容忍：禁止骚扰、仇恨、色情、暴力、诈骗或违法内容。")
                Text("🚩 看到不当内容可以举报，也可以屏蔽对方。我们会在 24 小时内处理举报，移除违规内容并封禁违规账号。")
                Text("🛍 闲置交易由同学之间自行完成，FoodBudies 不参与、不担保。")
                TextButton({ openWeb(context, "/terms") }) { Text("阅读完整用户协议") }
                Button(
                    onClick = { scope.launch { if (state.acceptTerms()) { state.pendingTerms = null; action() } } },
                    modifier = Modifier.fillMaxWidth().height(50.dp), colors = tomatoButton, shape = RoundedCornerShape(14.dp),
                ) { Text("同意并继续", fontWeight = FontWeight.Bold) }
                TextButton({ state.pendingTerms = null }, Modifier.align(Alignment.CenterHorizontally)) { Text("取消", color = Palette.umber) }
                Spacer(Modifier.height(8.dp))
            }
        }
    }
}

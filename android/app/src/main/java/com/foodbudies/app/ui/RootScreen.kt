package com.foodbudies.app.ui

import android.content.Intent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.foodbudies.app.Api
import com.foodbudies.app.AppState
import com.foodbudies.app.Catalog
import com.foodbudies.app.R
import com.foodbudies.app.money
import kotlinx.coroutines.delay

@Composable
fun RootScreen(state: AppState) {
    var tab by rememberSaveable { mutableStateOf(0) }
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(state.message) {
        state.message?.let { snackbar.showSnackbar(it); state.message = null }
    }
    PaperBackground {
        Scaffold(containerColor = Color.Transparent, snackbarHost = { SnackbarHost(snackbar) }) { inner ->
            Column(Modifier.fillMaxSize().padding(bottom = inner.calculateBottomPadding()).statusBarsPadding()) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Image(painterResource(R.drawable.wordmark), "FoodBudies 饭搭子", Modifier.height(40.dp))
                    Spacer(Modifier.weight(1f))
                    if (state.me != null) Avatar(state.me!!.displayName, state.me!!.avatarURL, 30.dp)
                }
                RunHeader(state)
                Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    listOf("搭", "社区", "我的搭饭").forEachIndexed { i, title ->
                        Column(Modifier.clickable { tab = i }, horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(title, fontWeight = FontWeight.Bold, fontSize = 17.sp, color = if (tab == i) Palette.tomato else Palette.ink)
                            Box(Modifier.padding(top = 4.dp).width(22.dp).height(3.dp).background(if (tab == i) Palette.tomato else Color.Transparent))
                        }
                    }
                }
                Box(Modifier.weight(1f)) {
                    when (tab) {
                        0 -> MenuScreen(state)
                        1 -> CommunityScreen(state)
                        else -> MyMealsScreen(state)
                    }
                }
            }
        }
        SignInAndTermsSheets(state)
    }
}

/** Countdown to the 9 AM cutoff, people joined, and the per-person delivery fee at 10/15 people. */
@Composable
fun RunHeader(state: AppState) {
    val run = state.run
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) { while (true) { now = System.currentTimeMillis(); delay(1000) } }
    val context = LocalContext.current
    Column(
        Modifier.padding(horizontal = 16.dp).fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Palette.straw)
            .border(1.dp, Color(0xFFE2B64E), RoundedCornerShape(18.dp)).padding(14.dp)
    ) {
        if (run == null) {
            Text(if (state.loadFailed) "连不上服务器，正在重试…" else "加载中…", color = Palette.umber)
            return@Column
        }
        val serverNow = now + state.clockOffsetMs
        val left = (run.cutoffAt.toLong() - serverNow).coerceAtLeast(0) / 1000
        Row(verticalAlignment = Alignment.Bottom) {
            if (run.isOpen) {
                Text("倒计时 ", color = Palette.tomato, fontWeight = FontWeight.Bold)
                Text("%02d:%02d:%02d".format(left / 3600, left / 60 % 60, left % 60), color = Palette.tomato, fontWeight = FontWeight.Bold, fontSize = 26.sp)
            } else {
                Text(if (run.phase == "locked") "已成团，今天送达" else "今天人数不够，已取消并退款", color = Palette.tomato, fontWeight = FontWeight.Bold, fontSize = 18.sp)
            }
        }
        Text("${campusTime(run.cutoffAt, "M月d日")} 上午 9 点截单 · 已有 ${run.count} 人", color = Palette.ink, fontSize = 13.sp)
        Spacer(Modifier.height(10.dp))
        LinearProgressIndicator(progress = { (run.count / 15f).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().height(6.dp),
            color = Palette.tomato, trackColor = Color(0xFFFFF3CF))
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("5 人 未起送", fontSize = 12.sp, color = Palette.umber)
            Text("10 人 ${money(Catalog.DELIVERY_CENTS / 10)}", fontSize = 12.sp, color = Palette.umber)
            Text("15 人 约${money(Catalog.DELIVERY_CENTS / 15)}", fontSize = 12.sp, color = Palette.umber)
        }
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.End) {
            Button(onClick = {
                val link = "${Api.baseUrl}/run/?day=${run.day}"
                context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_TEXT, "来饭搭子一起拼饭！满 ${Catalog.MINIMUM_PEOPLE} 人起送，人越多运费越便宜：$link")
                }, "邀请饭搭子"))
            }, colors = tomatoButton, shape = RoundedCornerShape(12.dp)) {
                Icon(Icons.Default.Add, null); Text(" 邀请饭搭子")
            }
        }
    }
}

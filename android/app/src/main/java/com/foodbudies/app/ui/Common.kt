package com.foodbudies.app.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import coil3.network.httpHeaders
import coil3.network.NetworkHeaders
import coil3.request.ImageRequest
import androidx.compose.ui.platform.LocalContext
import com.foodbudies.app.Api
import com.foodbudies.app.R
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

object Palette {
    val tomato = Color(0xFFB72F23)
    val umber = Color(0xFF655748)
    val ink = Color(0xFF33291F)
    val straw = Color(0xFFFFD877)
    val cream = Color(0xFFFBF6EA)
    val card = Color(0xFFFFFAF0)
    val line = Color(0xFFE8DCC4)
}

@Composable
fun FoodBudiesTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = lightColorScheme(
            primary = Palette.tomato, onPrimary = Color.White, secondary = Palette.umber,
            background = Palette.cream, surface = Palette.card, onSurface = Palette.ink, onBackground = Palette.ink,
            surfaceContainerLow = Palette.card, surfaceContainer = Palette.card, surfaceContainerHigh = Palette.card,
            surfaceContainerHighest = Palette.cream,
        ),
        content = content,
    )
}

@Composable
fun PaperBackground(content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize().background(Palette.cream)) {
        Image(painterResource(R.drawable.paper_grain), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop, alpha = 0.3f)
        content()
    }
}

val tomatoButton @Composable get() = ButtonDefaults.buttonColors(containerColor = Palette.tomato, contentColor = Color.White)

/** Server image (`/media/...`). Hall photos need the session token. */
@Composable
fun RemoteImage(path: String?, modifier: Modifier = Modifier, authorized: Boolean = false, contentScale: ContentScale = ContentScale.Crop) {
    val url = Api.absolute(path) ?: return Box(modifier.background(Palette.line))
    val context = LocalContext.current
    val request = ImageRequest.Builder(context).data(url).apply {
        if (authorized) Api.token?.let { httpHeaders(NetworkHeaders.Builder().set("Authorization", "Bearer $it").build()) }
    }.build()
    AsyncImage(model = request, contentDescription = null, modifier = modifier.background(Palette.line), contentScale = contentScale)
}

@Composable
fun Avatar(name: String, path: String?, size: Dp = 32.dp) {
    if (path != null) {
        RemoteImage(path, Modifier.size(size).clip(CircleShape))
    } else {
        Box(Modifier.size(size).clip(CircleShape).background(Palette.straw).border(1.dp, Palette.line, CircleShape), contentAlignment = Alignment.Center) {
            Text(name.take(1).ifEmpty { "饭" }, color = Palette.tomato, fontWeight = FontWeight.Bold, fontSize = (size.value * 0.45f).sp)
        }
    }
}

@Composable
fun Card(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Column(modifier.clip(RoundedCornerShape(16.dp)).background(Palette.card).border(1.dp, Palette.line, RoundedCornerShape(16.dp)).padding(14.dp)) {
        content()
    }
}

@Composable
fun SectionTitle(text: String) = Text(text, fontWeight = FontWeight.Bold, fontSize = 17.sp, color = Palette.ink, modifier = Modifier.padding(vertical = 6.dp))

private val chicago: TimeZone = TimeZone.getTimeZone("America/Chicago")

fun campusTime(ms: Double, pattern: String = "M月d日 HH:mm"): String =
    SimpleDateFormat(pattern, Locale.CHINA).apply { timeZone = chicago }.format(Date(ms.toLong()))

fun relativeTime(ms: Double, nowMs: Long = System.currentTimeMillis()): String {
    val minutes = (nowMs - ms.toLong()) / 60_000
    return when {
        minutes < 1 -> "刚刚"
        minutes < 60 -> "${minutes} 分钟前"
        minutes < 24 * 60 -> "${minutes / 60} 小时前"
        else -> campusTime(ms, "M月d日")
    }
}

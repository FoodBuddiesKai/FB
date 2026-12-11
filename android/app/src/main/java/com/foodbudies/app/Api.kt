package com.foodbudies.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.UUID

/** An error from the FoodBudies API, keyed by the server's `error` code. */
class ApiException(val status: Int, val code: String) : Exception(code) {
    val friendly: String get() = errorMessage(code)
}

fun errorMessage(code: String): String = when (code) {
    "network" -> "网络连接失败，请检查网络后重试。"
    "sign_in_required", "invalid_token" -> "请重新登录。"
    "account_suspended" -> "该账号已被停用。"
    "cutoff_reached" -> "本趟已在上午 9 点截单。"
    "payment_changed" -> "订单已变化，请重新核对。"
    "payment_incomplete" -> "付款未完成。"
    "payments_unavailable", "payment_provider_error" -> "暂时无法付款，请稍后再试。"
    "terms_required" -> "请先同意社区规范。"
    "content_rejected" -> "内容不符合社区规范，请修改后再发。"
    "active_order" -> "你还有进行中的订单，请先退出本趟再删除账号。"
    "forbidden" -> "没有操作权限。"
    "not_found" -> "内容已不存在。"
    "invalid_photo" -> "图片无法使用，请换一张。"
    "google_unavailable" -> "Google 登录暂未开通，请稍后再试。"
    "google_cancelled" -> "已取消登录。"
    else -> "出了点问题，请重试。"
}

fun newOperationId(): String = UUID.randomUUID().toString().lowercase()

/** Thin JSON client for the Cloudflare Worker API. The session token lives in app-private storage. */
object Api {
    val json = Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true }
    val baseUrl: String = BuildConfig.API_BASE_URL.trimEnd('/')
    val sessionExpired = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    private lateinit var prefs: android.content.SharedPreferences

    fun init(context: Context) {
        prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)
    }

    var token: String?
        get() = prefs.getString("token", null)
        set(value) { prefs.edit().apply { if (value == null) remove("token") else putString("token", value) }.apply() }

    fun absolute(path: String?): String? = when {
        path.isNullOrEmpty() -> null
        path.startsWith("http") -> path
        else -> baseUrl + path
    }

    suspend inline fun <reified T> get(path: String, query: Map<String, String> = emptyMap()): T =
        json.decodeFromString(raw("GET", path, query))

    suspend inline fun <reified T> send(method: String, path: String, body: JsonObject? = null, query: Map<String, String> = emptyMap()): T =
        json.decodeFromString(raw(method, path, query, body?.toString()))

    suspend inline fun <reified B, reified T> sendModel(method: String, path: String, body: B, query: Map<String, String> = emptyMap()): T =
        json.decodeFromString(raw(method, path, query, json.encodeToString(body)))

    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).build()

    suspend fun raw(method: String, path: String, query: Map<String, String> = emptyMap(), body: String? = null): String =
        withContext(Dispatchers.IO) {
            val url = (baseUrl + path).toHttpUrl().newBuilder().apply {
                query.entries.sortedBy { it.key }.forEach { addQueryParameter(it.key, it.value) }
            }.build()
            val requestBody = body?.toRequestBody("application/json; charset=utf-8".toMediaType())
                ?: if (method == "GET") null else ByteArray(0).toRequestBody(null)
            val request = Request.Builder().url(url).method(method, requestBody).header("Accept", "application/json")
                .apply { token?.let { header("Authorization", "Bearer $it") } }.build()
            val (status, text) = try {
                http.newCall(request).execute().use { it.code to it.body.string() }
            } catch (e: Exception) { throw ApiException(0, "network") }
            if (status !in 200..299) {
                val code = runCatching { json.parseToJsonElement(text).jsonObject["error"]?.jsonPrimitive?.content }.getOrNull() ?: "http_$status"
                if (status == 401) sessionExpired.tryEmit(Unit)
                throw ApiException(status, code)
            }
            text
        }
}

fun body(build: JsonObjectBuilder.() -> Unit): JsonObject = buildJsonObject(build)

/** Re-encodes a picked photo as a small JPEG (orientation applied, metadata incl. location dropped). */
object ImageTools {
    suspend fun jpegBase64(context: Context, uri: Uri, maxPixel: Int = 1600, maxBytes: Int = 1_900_000): String =
        withContext(Dispatchers.IO) {
            val source = ImageDecoder.createSource(context.contentResolver, uri)
            val bitmap = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                val w = info.size.width; val h = info.size.height
                val scale = minOf(1.0, maxPixel.toDouble() / maxOf(w, h))
                decoder.setTargetSize(maxOf(1, (w * scale).toInt()), maxOf(1, (h * scale).toInt()))
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            }
            var quality = 85
            var bytes: ByteArray
            do {
                val out = ByteArrayOutputStream()
                bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
                bytes = out.toByteArray()
                quality -= 15
            } while (bytes.size > maxBytes && quality > 20)
            if (bytes.size > maxBytes) throw ApiException(400, "invalid_photo")
            Base64.encodeToString(bytes, Base64.NO_WRAP)
        }
}

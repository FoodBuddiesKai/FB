package com.foodbudies.app

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.put

/** One shared app state: account, the current run (polled every 3 s), the basket and checkout. */
class AppState : ViewModel() {
    var me by mutableStateOf<Me?>(null); private set
    var run by mutableStateOf<RunView?>(null); private set
    var clockOffsetMs by mutableStateOf(0L); private set
    var loadFailed by mutableStateOf(false); private set
    val quantities = mutableStateListOf(*Array(Catalog.items.size) { 0 })
    var stop by mutableIntStateOf(0)
    var useBalance by mutableStateOf(true)
    var busy by mutableStateOf(false); private set
    var message by mutableStateOf<String?>(null)

    /** Set when an action needs an account: the UI shows the sign-in sheet, then runs it. */
    var pendingSignIn by mutableStateOf<(() -> Unit)?>(null)
    var pendingTerms by mutableStateOf<(() -> Unit)?>(null)

    private var poller: Job? = null
    private var seeded = false

    init {
        viewModelScope.launch { Api.sessionExpired.collect { if (Api.token != null) signOutLocally() } }
        if (Api.token != null) viewModelScope.launch { loadMe() }
    }

    val signedIn get() = me != null
    val foodCents get() = Catalog.foodCents(quantities)
    val basketIsEmpty get() = quantities.all { it == 0 }
    val basketChanged get() = run?.quantities != null && (run?.quantities != quantities.toList() || run?.stop != stop)

    val displayTotalCents: Int?
        get() {
            val run = run ?: return null
            val payment = run.payment
            if (payment != null && !basketChanged) {
                when (payment.status) {
                    "settled" -> return payment.foodCents + (payment.finalFeeCents ?: 0)
                    "prepaid" -> return payment.prepaidCents
                }
            }
            return if (basketIsEmpty) 0 else foodCents + Catalog.PREPAID_FEE_CENTS
        }

    // ---- Account

    fun requireSignIn(action: () -> Unit) { if (signedIn) action() else pendingSignIn = action }

    fun requireCommunityTerms(action: () -> Unit) = requireSignIn {
        if (me?.termsAccepted == true) action() else pendingTerms = action
    }

    suspend fun loadMe() {
        try { me = Api.get("/api/me") } catch (e: ApiException) { if (e.status == 401) signOutLocally() }
    }

    /** Google sign-in through Credential Manager; the backend verifies the ID token. */
    suspend fun signInWithGoogle(context: Context): Boolean {
        if (BuildConfig.GOOGLE_WEB_CLIENT_ID.isEmpty()) { message = errorMessage("google_unavailable"); return false }
        return try {
            val option = GetSignInWithGoogleOption.Builder(BuildConfig.GOOGLE_WEB_CLIENT_ID).build()
            val result = CredentialManager.create(context)
                .getCredential(context, GetCredentialRequest.Builder().addCredentialOption(option).build())
            val google = GoogleIdTokenCredential.createFrom(result.credential.data)
            val response: SignInResponse = Api.send("POST", "/api/auth/google", body {
                put("idToken", google.idToken); put("fullName", google.givenName ?: google.displayName ?: "")
            })
            Api.token = response.token
            loadMe()
            resetForAccountChange()
            true
        } catch (e: GetCredentialCancellationException) { false
        } catch (e: ApiException) { message = e.friendly; false
        } catch (e: Exception) { message = "Google 登录失败：" + (e.message ?: e.javaClass.simpleName); false }
    }

    suspend fun acceptTerms(): Boolean = try {
        me = Api.send("PATCH", "/api/me", body { put("acceptTerms", true) }); true
    } catch (e: ApiException) { message = e.friendly; false }

    suspend fun updateNickname(name: String) = try {
        me = Api.send("PATCH", "/api/me", body { put("nickname", name.trim()) }); true
    } catch (e: ApiException) { message = e.friendly; false }

    suspend fun updateAvatar(context: Context, uri: android.net.Uri) = try {
        val photo = ImageTools.jpegBase64(context, uri, maxPixel = 512)
        Api.raw("PUT", "/api/me/avatar", body = body { put("photo", photo) }.toString())
        loadMe(); true
    } catch (e: ApiException) { message = e.friendly; false }

    fun signOut() = viewModelScope.launch {
        runCatching { Api.raw("POST", "/api/auth/signout") }
        signOutLocally()
    }

    suspend fun deleteAccount(): Boolean = try {
        Api.raw("DELETE", "/api/me"); signOutLocally(); true
    } catch (e: ApiException) { message = e.friendly; false }

    private fun signOutLocally() {
        Api.token = null
        me = null
        resetForAccountChange()
    }

    // ---- Run sync

    fun startPolling() {
        if (poller != null) return
        poller = viewModelScope.launch {
            while (isActive) { refresh(); delay(3_000) }
        }
    }

    fun stopPolling() { poller?.cancel(); poller = null }

    suspend fun refresh() {
        try {
            val requested = System.currentTimeMillis()
            val view: RunView = Api.get("/api/runs/${Catalog.RUN_ID}")
            val received = System.currentTimeMillis()
            clockOffsetMs = view.serverNow.toLong() - (requested + received) / 2
            apply(view)
            loadFailed = false
        } catch (e: ApiException) { loadFailed = run == null }
    }

    private fun apply(view: RunView) {
        if (run?.day != view.day) seeded = false
        run = view
        val saved = view.quantities
        if (!seeded && saved != null && saved.size == quantities.size) {
            saved.forEachIndexed { i, q -> quantities[i] = q }
            stop = view.stop ?: 0
            seeded = true
        } else if (!view.joined && !seeded) seeded = true
    }

    private fun resetForAccountChange() {
        seeded = false
        for (i in quantities.indices) quantities[i] = 0
        viewModelScope.launch { refresh() }
    }

    fun change(index: Int, delta: Int) {
        quantities[index] = (quantities[index] + delta).coerceIn(0, Catalog.MAX_QUANTITY)
    }

    // ---- Checkout

    data class Quote(val foodCents: Int, val feeCents: Int, val alreadyPaidCents: Int, val walletCents: Int, val cardCents: Int, val refundCents: Int)

    fun quote(): Quote {
        val previous = if (run?.hasPrepaid == true) run?.payment else null
        val paid = (previous?.walletUsedCents ?: 0) + (previous?.externalPaidCents ?: 0)
        val difference = foodCents + Catalog.PREPAID_FEE_CENTS - paid
        val wallet = if (useBalance) minOf(run?.wallet?.balanceCents ?: 0, maxOf(0, difference)) else 0
        return Quote(foodCents, Catalog.PREPAID_FEE_CENTS, paid, wallet, maxOf(0, difference) - wallet, maxOf(0, -difference))
    }

    suspend fun beginCheckout(operationId: String): CheckoutResponse {
        val run = run ?: throw ApiException(0, "network")
        busy = true
        try {
            val response: CheckoutResponse = Api.sendModel("POST", "/api/runs/${Catalog.RUN_ID}/checkout",
                OrderRequest(quantities.toList(), stop, useBalance, run.paymentRevision, operationId), mapOf("day" to run.day))
            response.run?.let { this.run = it }
            return response
        } finally { busy = false }
    }

    /** Called after Stripe's PaymentSheet reports success; retries briefly while Stripe settles. */
    suspend fun completeCheckout(id: String) {
        busy = true
        try {
            var last: ApiException = ApiException(0, "network")
            repeat(5) { attempt ->
                try {
                    val response: CheckoutResponse = Api.send("POST", "/api/checkouts/$id/complete")
                    response.run?.let { run = it }
                    return
                } catch (e: ApiException) {
                    if (e.code != "payment_incomplete") throw e
                    last = e
                    delay(1_000L * (attempt + 1))
                }
            }
            throw last
        } finally { busy = false }
    }

    suspend fun withdraw() {
        val run = run ?: return
        busy = true
        try {
            this.run = Api.sendModel("DELETE", "/api/runs/${Catalog.RUN_ID}",
                WithdrawRequest(newOperationId(), run.paymentRevision, false), mapOf("day" to run.day))
            for (i in quantities.indices) quantities[i] = 0
        } finally { busy = false }
    }
}

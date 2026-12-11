package com.foodbudies.app.ui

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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.foodbudies.app.ApiException
import com.foodbudies.app.AppState
import com.foodbudies.app.Catalog
import com.foodbudies.app.money
import com.foodbudies.app.newOperationId
import com.stripe.android.PaymentConfiguration
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.PaymentSheetResult
import com.stripe.android.paymentsheet.rememberPaymentSheet
import kotlinx.coroutines.launch

@Composable
fun MenuScreen(state: AppState) {
    var filter by remember { mutableStateOf(0) }
    var showCheckout by remember { mutableStateOf(false) }
    var showOrder by remember { mutableStateOf(false) }
    val visible = Catalog.items.withIndex().filter { (_, item) -> filter == 0 || (filter == 1) == !item.isDrink }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("全部", "餐品", "饮品").forEachIndexed { i, title ->
                FilterChip(selected = filter == i, onClick = { filter = i }, label = { Text(title) },
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Palette.tomato, selectedLabelColor = Color.White))
            }
        }
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(visible, key = { it.value.id }) { (index, item) ->
                Card {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Image(painterResource(item.image), item.name, Modifier.size(84.dp).clip(RoundedCornerShape(10.dp)), contentScale = ContentScale.Crop)
                        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                            Text(item.name, fontWeight = FontWeight.SemiBold, color = Palette.ink)
                            Text(money(item.priceCents), color = Palette.tomato, fontWeight = FontWeight.Bold)
                        }
                        Stepper(state.quantities[index], enabled = state.run?.isOpen == true,
                            onMinus = { state.change(index, -1) }, onPlus = { state.change(index, 1) })
                    }
                }
            }
        }
        BottomBar(state, onPay = { state.requireSignIn { showCheckout = true } }, onShowOrder = { showOrder = true })
    }
    if (showCheckout) CheckoutSheet(state) { showCheckout = false }
    if (showOrder) OrderSheet(state) { showOrder = false }
}

@Composable
private fun Stepper(value: Int, enabled: Boolean, onMinus: () -> Unit, onPlus: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        if (value > 0) {
            IconButton(onClick = onMinus, enabled = enabled, modifier = Modifier.size(34.dp),
                colors = IconButtonDefaults.iconButtonColors(containerColor = Palette.line)) { Icon(Icons.Default.Remove, "减少") }
            Text("$value", Modifier.width(30.dp), fontWeight = FontWeight.Bold, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        }
        IconButton(onClick = onPlus, enabled = enabled, modifier = Modifier.size(34.dp),
            colors = IconButtonDefaults.iconButtonColors(containerColor = Palette.tomato, contentColor = Color.White)) { Icon(Icons.Default.Add, "添加") }
    }
}

@Composable
private fun BottomBar(state: AppState, onPay: () -> Unit, onShowOrder: () -> Unit) {
    val run = state.run
    val total = state.displayTotalCents ?: 0
    val prepaid = run?.hasPrepaid == true
    val (label, enabled) = when {
        run == null -> "加载中" to false
        !run.isOpen && run.joined -> "查看订单" to true
        !run.isOpen -> "已截单" to false
        prepaid && !state.basketChanged -> "已预付 · 查看" to true
        prepaid -> "更新订单" to !state.basketIsEmpty
        state.basketIsEmpty -> "先选餐品" to false
        else -> "去预付" to true
    }
    Row(
        Modifier.fillMaxWidth().background(Palette.card).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(money(total), color = Palette.tomato, fontWeight = FontWeight.Bold, fontSize = 24.sp)
            Text(if (prepaid) "已预付（含 $5 运费预付）" else "含 $5 运费预付，成团后多退少补", fontSize = 11.sp, color = Palette.umber)
        }
        Button(onClick = { if (label.startsWith("已预付") || label == "查看订单") onShowOrder() else onPay() }, enabled = enabled,
            colors = tomatoButton, shape = RoundedCornerShape(12.dp)) { Text(label, fontWeight = FontWeight.Bold) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CheckoutSheet(state: AppState, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var checkoutId by remember { mutableStateOf<String?>(null) }
    val operationId = remember { newOperationId() }
    val paymentSheet = rememberPaymentSheet { result ->
        when (result) {
            is PaymentSheetResult.Completed -> scope.launch {
                try { checkoutId?.let { state.completeCheckout(it) }; state.message = "预付成功！"; onDismiss() }
                catch (e: ApiException) { state.message = e.friendly }
            }
            is PaymentSheetResult.Canceled -> Unit
            is PaymentSheetResult.Failed -> state.message = "付款失败：" + (result.error.localizedMessage ?: "")
        }
    }
    val quote = state.quote()
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Palette.cream) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
            SectionTitle("确认预付")
            Catalog.items.forEachIndexed { i, item ->
                val q = state.quantities[i]
                if (q > 0) Row(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                    Text("${item.name} × $q", Modifier.weight(1f)); Text(money(item.priceCents * q))
                }
            }
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = Palette.line)
            Line("运费预付", money(quote.feeCents))
            if (quote.alreadyPaidCents > 0) Line("之前已付", "-" + money(quote.alreadyPaidCents))
            if (quote.walletCents > 0) Line("钱包抵扣", "-" + money(quote.walletCents))
            if (quote.refundCents > 0) Line("将退回", money(quote.refundCents))
            Line("本次刷卡", money(quote.cardCents), bold = true)
            Text("运费 $50 由所有人平摊：满 10 人每人 $5，人越多越便宜，多出的钱截单后退回钱包。不满 10 人自动取消并原路退款。",
                fontSize = 12.sp, color = Palette.umber, modifier = Modifier.padding(vertical = 8.dp))
            SectionTitle("取餐点")
            Catalog.stops.forEachIndexed { i, stop ->
                Row(Modifier.fillMaxWidth().clickable { state.stop = i }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = state.stop == i, onClick = { state.stop = i }); Text(stop)
                }
            }
            val balance = state.run?.wallet?.balanceCents ?: 0
            if (balance > 0) Row(verticalAlignment = Alignment.CenterVertically) {
                Text("使用钱包余额 ${money(balance)}", Modifier.weight(1f)); Switch(state.useBalance, { state.useBalance = it })
            }
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = {
                    scope.launch {
                        try {
                            val response = state.beginCheckout(operationId)
                            if (response.status == "completed") { state.message = "订单已更新"; onDismiss(); return@launch }
                            val key = response.publishableKey
                            val secret = response.clientSecret
                            if (key == null || secret == null) { state.message = "暂时无法付款，请稍后再试。"; return@launch }
                            PaymentConfiguration.init(context, key)
                            checkoutId = response.checkoutId
                            paymentSheet.presentWithPaymentIntent(secret, PaymentSheet.Configuration.Builder("FoodBudies 饭搭子").build())
                        } catch (e: ApiException) { state.message = e.friendly }
                    }
                },
                enabled = !state.busy && !state.basketIsEmpty, modifier = Modifier.fillMaxWidth().height(50.dp),
                colors = tomatoButton, shape = RoundedCornerShape(14.dp),
            ) { Text(if (quote.cardCents > 0) "支付 ${money(quote.cardCents)}" else "确认", fontWeight = FontWeight.Bold) }
        }
    }
}

@Composable
private fun Line(title: String, value: String, bold: Boolean = false) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
        Text(title, Modifier.weight(1f), fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)
        Text(value, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal, color = if (bold) Palette.tomato else Palette.ink)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OrderSheet(state: AppState, onDismiss: () -> Unit) {
    val run = state.run ?: return
    val scope = rememberCoroutineScope()
    var confirmWithdraw by remember { mutableStateOf(false) }
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = Palette.cream) {
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
            SectionTitle("我的订单 · ${campusTime(run.cutoffAt, "M月d日")}")
            val q = run.quantities ?: List(Catalog.items.size) { 0 }
            Catalog.items.forEachIndexed { i, item -> if (q.getOrElse(i) { 0 } > 0) Line("${item.name} × ${q[i]}", money(item.priceCents * q[i])) }
            Line("取餐点", Catalog.stops.getOrElse(run.stop ?: 0) { "" })
            run.payment?.let { p ->
                HorizontalDivider(Modifier.padding(vertical = 8.dp), color = Palette.line)
                Line("状态", when (p.status) { "prepaid" -> "已预付"; "settled" -> "已结算"; "cancelled" -> "已取消（已退款）"; "withdrawn" -> "已退出"; else -> p.status })
                Line("预付合计", money(p.prepaidCents))
                p.finalFeeCents?.let { Line("实际运费", money(it)) }
                if (p.creditCents > 0) Line("退回钱包", money(p.creditCents))
                if (p.externalRefundCents > 0) Line("退回原卡", money(p.externalRefundCents))
            }
            if (run.isOpen && run.hasPrepaid) {
                Spacer(Modifier.height(12.dp))
                OutlinedButton(onClick = { confirmWithdraw = true }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) {
                    Text("退出本趟（全额退款）", color = Palette.tomato)
                }
            }
        }
    }
    if (confirmWithdraw) AlertDialog(
        onDismissRequest = { confirmWithdraw = false },
        title = { Text("确定退出本趟？") },
        text = { Text("刷卡的钱会原路退回，钱包抵扣的部分退回钱包。") },
        confirmButton = { TextButton({
            confirmWithdraw = false
            scope.launch { try { state.withdraw(); state.message = "已退出，退款处理中"; onDismiss() } catch (e: ApiException) { state.message = e.friendly } }
        }) { Text("退出", color = Palette.tomato) } },
        dismissButton = { TextButton({ confirmWithdraw = false }) { Text("再想想") } },
    )
}

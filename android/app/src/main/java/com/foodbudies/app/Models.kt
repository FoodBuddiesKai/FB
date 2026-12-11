package com.foodbudies.app

import kotlinx.serialization.Serializable

/** Menu: must match backend/src/menu.mjs (same IDs, order and cent prices). */
data class MenuItem(val id: String, val name: String, val priceCents: Int, val isDrink: Boolean, val image: Int)

object Catalog {
    val items = listOf(
        MenuItem("meal", "Pub Buffet 定制盒饭", 500, false, R.drawable.menu_meal),
        MenuItem("shrimp", "Shrimp Fried Rice", 1000, false, R.drawable.menu_shrimp),
        MenuItem("pandan-lunch", "Pandan Chicken Lunch Set", 2750, false, R.drawable.menu_pandan_lunch),
        MenuItem("pandan", "Pandan Chicken Set", 2108, false, R.drawable.menu_pandan),
        MenuItem("curry", "Curry Tofu Casserole Set", 1731, false, R.drawable.menu_curry),
        MenuItem("niangpi", "Lanzhou-Style Niangpi", 1636, false, R.drawable.menu_niangpi),
        MenuItem("roujiamo", "Niangpi & Pork Roujiamo Set", 2607, false, R.drawable.menu_roujiamo),
        MenuItem("purple-tea", "Da Hong Pao Soy & Purple Rice Meal Tea", 954, true, R.drawable.menu_purple_tea),
        MenuItem("osmanthus", "Osmanthus Fermented-Rice Jelly Milk Tea", 900, true, R.drawable.menu_osmanthus),
        MenuItem("jasmine", "Jasmine Triple-Fruit Tea", 1009, true, R.drawable.menu_jasmine),
    )
    val stops = listOf("Coffman Union", "Northrop Mall", "Superblock")
    const val RUN_ID = "umn-afternoon"
    const val CAMPUS = "umn"
    const val PREPAID_FEE_CENTS = 500
    const val DELIVERY_CENTS = 5000
    const val MINIMUM_PEOPLE = 10
    const val MAX_QUANTITY = 30

    fun item(id: String?) = items.firstOrNull { it.id == id }
    fun foodCents(quantities: List<Int>) = items.zip(quantities).sumOf { (item, q) -> item.priceCents * q }
}

fun money(cents: Int): String {
    val sign = if (cents < 0) "-" else ""
    val v = kotlin.math.abs(cents)
    return "%s$%d.%02d".format(sign, v / 100, v % 100)
}

@Serializable data class RunPayment(
    val status: String, val foodCents: Int, val prepaidCents: Int, val walletUsedCents: Int,
    val externalPaidCents: Int, val creditCents: Int, val externalRefundCents: Int, val finalFeeCents: Int? = null,
)
@Serializable data class WalletEntry(val day: String, val kind: String, val deltaCents: Int, val createdAt: Double)
@Serializable data class Wallet(val balanceCents: Int, val entries: List<WalletEntry> = emptyList())
@Serializable data class RunView(
    val day: String, val cutoffAt: Double, val serverNow: Double, val phase: String, val count: Int,
    val joined: Boolean, val index: Int? = null, val quantities: List<Int>? = null, val stop: Int? = null,
    val payment: RunPayment? = null, val paymentRevision: Int, val wallet: Wallet,
) {
    val isOpen get() = phase == "open"
    val hasPrepaid get() = payment?.status == "prepaid"
}
@Serializable data class OrderRequest(val quantities: List<Int>, val stop: Int, val useBalance: Boolean, val revision: Int, val operationId: String)
@Serializable data class WithdrawRequest(val operationId: String, val revision: Int, val useBalance: Boolean)
@Serializable data class CheckoutResponse(
    val status: String, val run: RunView? = null, val checkoutId: String? = null, val amountCents: Int? = null,
    val clientSecret: String? = null, val publishableKey: String? = null, val merchantDisplayName: String? = null,
)

@Serializable data class Me(
    val id: String, val nickname: String, val displayName: String, val avatarURL: String? = null,
    val outfit: String = "", val termsAccepted: Boolean, val isAdmin: Boolean,
)
@Serializable data class SignInResponse(val token: String, val userId: String)

@Serializable data class Author(val id: String, val name: String, val avatarURL: String? = null)
@Serializable data class ListingItem(val id: String, val name: String, val priceCents: Int, val hasPhoto: Boolean, val photoURL: String? = null)
@Serializable data class Post(
    val id: String, val topic: String, val authorId: String, val author: Author, val owned: Boolean, val liked: Boolean,
    val likeCount: Int, val commentCount: Int, val text: String, val productId: String? = null, val photoURL: String? = null,
    val items: List<ListingItem>? = null, val runDay: String? = null, val createdAt: Double,
) { val isMarket get() = topic == "secondhand" }
@Serializable data class PostList(val posts: List<Post>)
@Serializable data class PostEnvelope(val post: Post)
@Serializable data class Comment(
    val id: String, val postId: String, val authorId: String, val author: Author, val owned: Boolean, val text: String,
    val itemId: String? = null, val itemName: String? = null, val createdAt: Double,
)
@Serializable data class CommentList(val comments: List<Comment>)

@Serializable data class HallMessage(
    val id: String, val sequence: Int, val authorName: String, val authorKey: String, val authorRole: String,
    val avatarURL: String? = null, val isMine: Boolean, val text: String, val createdAt: Double,
    val hasPhoto: Boolean? = null, val photoURL: String? = null, val pickup: String? = null, val replies: List<HallMessage>? = null,
)
@Serializable data class HallViewer(val canReply: Boolean, val canPostArrival: Boolean)
@Serializable data class HallSnapshot(val viewer: HallViewer, val notices: List<HallMessage>, val messages: List<HallMessage>)

@Serializable data class BlockedUser(val id: String, val name: String)
@Serializable data class BlockList(val users: List<BlockedUser>)
@Serializable data class Report(val id: Int, val target_type: String, val target_id: String, val reason: String, val created_at: Double)
@Serializable data class ReportList(val reports: List<Report>)

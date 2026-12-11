(function (root) {
  "use strict";
  function topic(question) {
    const q = question.trim().toLowerCase();
    if (/(下单|付款|支付|取消订单|place my order|pay for me|cancel my order)/.test(q) && /(帮|替|请你|for me|my order)/.test(q)) return "other";
    if (/(退|差额|抵扣|余额|refund|credit|balance|money back|savings)/.test(q)) return "refund";
    if (/(截单|截止|cut.?off|deadline|clos(?:e|es|ing)|last order)/.test(q)) return "cutoff";
    if (/(取餐|拿餐|到餐|送达|送到|几点到|到了吗|到哪取|什么时候到|arriv|pick.?up|collect|ready|delivery time|food here)/.test(q)) return "pickup";
    if (/^(几点|几时|什么时间|what time|by when)[?？!！.。 ]*$/.test(q)) return "cutoff";
    if (/(费|运费|配送|平摊|分摊|多少钱|多少人|几人|下一档|人均|起送|成团|shipping|delivery|fee|price|how much|how many|next flag|joined|minimum)/.test(q)) return "fee";
    return "other";
  }
  function reply(kind, ctx) {
    const en = ctx.language === "en";
    if (kind === "fee") return ctx.feeText;
    if (kind === "cutoff") {
      if (ctx.phase === "cancelled" || ctx.phase === "locked" || ctx.pastCutoff)
        return en ? "This run closed at 9 AM Minnesota time." : "这趟已在明州时间上午 9 点截单。";
      return en ? "Orders close at 9 AM Minnesota time." : "每天明州时间上午 9 点截单。";
    }
    if (kind === "pickup") return en ? "Check My Meals → Reminders for the pickup notice." : "去「我的搭饭 → 提醒大厅」查看到餐通知。";
    if (kind === "refund") {
      if (ctx.phase === "cancelled")
        return en ? "This run fell short of 10. Wallet payments go back to your balance. The rest goes back to the original payment method."
          : "这趟未满 10 人。余额支付的部分退回余额，其余退回原支付方式。";
      return en ? "At cutoff, any unused part of the $5 delivery prepayment goes to your FoodBudies balance for next time. With 25 people, that’s $3 each. Below 10, payments go back to their original sources."
        : "成团后，预付的 $5 配送费多收的部分退到饭搭子余额，下次可抵扣。若最终有 25 人，每人退 $3。未满 10 人，原路退回。";
    }
    return en ? "I can answer questions about delivery fees, the order cutoff and delivery refunds." : "我能回答这趟的配送费、截单时间和配送退差。";
  }
  function idleSchedule(eligible, reveal, timers = root) {
    let timer, shown = 0;
    function stop() {timers.clearTimeout(timer);}
    function restart() {
      stop();
      if (shown >= 2) return;
      timer = timers.setTimeout(() => {
        if (eligible()) {shown++;reveal(shown);}
        else restart();
      }, shown ? 180000 : 45000);
    }
    return {restart, stop};
  }
  const api = {topic,reply,idleSchedule};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FoodBudiesMinerChat = api;
})(globalThis);

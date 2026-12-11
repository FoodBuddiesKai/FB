(function () {
  "use strict";

  const deliveryCents = 5000;
  const minimumPeople = 10;

  function seatFee(n, index) {
    return Math.floor(deliveryCents / n) + Number(index < deliveryCents % n);
  }

  // The public track displays the group average. Wallet settlement uses seatFee,
  // which assigns the remainder by roster position and preserves all 5000 cents.
  function deliveryLabel(people) {
    if (people < minimumPeople) return "未起送";
    if (people > deliveryCents) return "<$0.01";
    const approximate = deliveryCents % people === 0 ? "" : "约";
    return approximate + "$" + (Math.round(deliveryCents / people) / 100).toFixed(2);
  }

  function nextFlag(count) {
    return count - count % 5 + 5;
  }

  // Group averages are estimates; checkout still settles each seat in exact cents.
  function minerMessage(count, phase, language = "zh") {
    const en = language === "en";
    const fee = n => deliveryLabel(n).replace(/\.00$/, "").replace("约", en ? "about " : "约 ").replace("<", en ? "under " : "不足 ");
    if (phase === "sync") return en ? "Updating this group…" : "正在同步本趟拼餐…";
    if (phase === "upcoming") return en ? "Ordering hasn’t opened yet." : "本趟尚未开始。";
    if (phase === "cancelled") return en ? `Closed with ${count} joined. No delivery charge.` : `本趟 ${count} 人，未成团，免配送费。`;
    if (phase === "locked") return en ? `Closed with ${count} joined. Delivery averages ${fee(count)}/person.` : `已截单，${count} 人成团。人均配送 ${fee(count)}。`;
    if (count < minimumPeople) {
      const needed = minimumPeople - count;
      return en ? `${count} joined. ${needed} more to start at ${fee(minimumPeople)}/person.` : `已搭 ${count} 人啦！再搭 ${needed} 人就起送，配送 ${fee(minimumPeople)}/人。`;
    }
    const next = nextFlag(count);
    const currentFee = fee(count), nextFee = fee(next), remaining = next - count;
    if (en) return `${count} joined! Delivery is ${currentFee}/person. ${remaining} more for ${nextFee}/person.`;
    const current = currentFee.startsWith("$") ? " " + currentFee : currentFee;
    const target = nextFee.startsWith("$") ? `就是 ${nextFee}/人啦。` : `，人均${nextFee} 啦。`;
    return `已搭 ${count} 人啦！现在配送费${current}/人，再搭 ${remaining} 人${target}`;
  }

  function track(count) {
    const middle = Math.max(10, nextFlag(count) - 5);
    const flags = [middle - 5, middle, middle + 5];
    // The first flag has its own approach from zero. Three equally wide slots
    // keep their numbers and prices centred together as the window advances.
    const progress = count < 5 ? count / 5 * (100 / 6) : 50 + (count - middle) * (100 / 15);
    return {flags, progress};
  }

  function splitCents(n) {
    if (!Number.isSafeInteger(n) || n < 1) {
      throw new RangeError("Participant count must be a positive integer.");
    }
    return Array.from({ length: n }, (_, index) => seatFee(n, index));
  }

  function quote({ others, ownIndex, joined, foodCents }) {
    if (!Number.isSafeInteger(others) || others < 0 || !Number.isSafeInteger(others + 1)) {
      throw new RangeError("Other participants must be a nonnegative integer.");
    }
    if (!Number.isSafeInteger(foodCents) || foodCents < 0) {
      throw new RangeError("Food price must be a nonnegative integer in cents.");
    }
    const n = others + 1;
    const index = joined ? ownIndex : n - 1;
    if (!Number.isSafeInteger(index) || index < 0 || index >= n) {
      throw new RangeError("Participant index must be within this group's roster.");
    }
    const needed = Math.max(0, minimumPeople - n);
    const underMin = needed > 0;
    const fee = underMin ? deliveryCents / minimumPeople : seatFee(n, index);
    return { n, fee, total: foodCents + fee, underMin, needed };
  }

  function locked({ others, ownIndex, foodCents }) {
    const result = quote({ others, ownIndex, joined: true, foodCents });
    if (result.underMin) {
      return { cancelled: true, n: result.n, fee: 0, total: 0 };
    }
    return { cancelled: false, n: result.n, fee: result.fee, total: result.total };
  }

  const api = { minerMessage, splitCents, quote, locked, deliveryLabel, nextFlag, track };
  if (typeof window !== "undefined") window.PoolPricing = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

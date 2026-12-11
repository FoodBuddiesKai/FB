(function (root) {
  "use strict";
  const key = "foodbuddies.sample-wallet.v1";
  const lockName = key + ".transaction";
  const dailyPrefix = "foodbuddies.pool.v3.sample.";
  const legacyKey = "foodbuddies.pool.v2.sample";
  const receiptKey = "foodbuddies.pool.last-order.sample";
  let fallbackDatabase;

  function read() {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : {balanceCents: 0, entries: [], runs: {}};
  }

  // Browsers without Web Locks can serialize the same synchronous critical
  // section through an exclusive IndexedDB read/write transaction.
  function exclusively(work) {
    if (root.navigator?.locks) return root.navigator.locks.request(lockName, work);
    if (!root.indexedDB) return Promise.reject(new Error("浏览器未开启本地存储。"));
    if (!fallbackDatabase) fallbackDatabase = new Promise((resolve, reject) => {
      const request = root.indexedDB.open(lockName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("mutex");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return fallbackDatabase.then(db => new Promise((resolve, reject) => {
      const tx = db.transaction("mutex", "readwrite");
      let result, failure;
      tx.objectStore("mutex").get("wallet").onsuccess = () => {
        try { result = work(); } catch (error) { failure = error; tx.abort(); }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error);
      tx.onerror = () => reject(failure || tx.error);
    }));
  }

  function quote(foodCents, payment, balanceCents, useBalance) {
    if (!Number.isSafeInteger(foodCents) || foodCents < 0 || !Number.isSafeInteger(foodCents + 500) ||
        !Number.isSafeInteger(balanceCents) || balanceCents < 0) throw new Error("无效金额");
    const targetCents = foodCents + 500;
    const previousCents = payment?.status === "prepaid" ? payment.prepaidCents : 0;
    const deltaCents = targetCents - previousCents;
    const walletCents = useBalance ? Math.min(balanceCents, Math.max(0, deltaCents)) : 0;
    const externalCents = Math.max(0, deltaCents) - walletCents;
    const refundExternalCents = Math.min(payment?.externalPaidCents || 0, Math.max(0, -deltaCents));
    const refundWalletCents = Math.max(0, -deltaCents) - refundExternalCents;
    return {targetCents,previousCents,deltaCents,walletCents,externalCents,refundWalletCents,refundExternalCents};
  }

  function walletChange(book, day, kind, deltaCents, time) {
    if (!deltaCents) return;
    book.balanceCents += deltaCents;
    book.entries.unshift({day, kind, deltaCents, createdAt: time});
  }

  function finish(book, day, seat, time) {
    if (seat.phase !== "open") return;
    const count = seat.others + Number(seat.joined);
    seat.phase = count >= 10 ? "locked" : "cancelled";
    if (seat.joined) seat.settled = PoolPricing.locked({
      others: seat.others, ownIndex: seat.index, foodCents: seat.foodCents
    });
    const p = seat.payment;
    if (p?.status !== "prepaid") return;
    const success = seat.phase === "locked";
    p.status = success ? "settled" : "cancelled";
    p.finalFeeCents = success ? seat.settled.fee : 0;
    p.creditCents = success ? 500 - p.finalFeeCents : p.walletUsedCents;
    p.externalRefundCents = success ? 0 : p.externalPaidCents;
    walletChange(book, day, p.status, p.creditCents, time);
    seat.paymentRevision++;
  }

  function takeSeat(oldState, foodCents, cutoffAt) {
    return {
      others: oldState.others, joined: oldState.joined, index: oldState.index,
      quantities: [...oldState.quantities], stop: oldState.stop, settled: oldState.settled,
      phase: oldState.phase, foodCents, cutoffAt, paymentRevision: 0, payment: null
    };
  }

  function result(book, day) {
    return {seat: book.runs[day] || null, wallet: {balanceCents: book.balanceCents, entries: book.entries}};
  }

  function preview(day) {return result(read(), day);}

  function hasOverdue(time) {
    return Object.values(read().runs).some(seat => seat.phase === "open" && time >= seat.cutoffAt);
  }

  function run(day, cutoffAt, oldState, foodCents, clock, operation = {}) {
    return exclusively(() => {
      const now = clock();
      const book = read();
      let dirty = false;
      for (const [date, seat] of Object.entries(book.runs)) {
        if (seat.phase === "open" && now >= seat.cutoffAt) {
          finish(book, date, seat, now);
          dirty = true;
        }
      }
      // A later stale checkout can be rejected without postponing earlier refunds.
      if (dirty) localStorage.setItem(key, JSON.stringify(book));
      const {kind} = operation;
      if (kind) {
        const seat = book.runs[day] || (book.runs[day] = takeSeat(oldState, foodCents, cutoffAt));
        if (kind === "close" || now >= cutoffAt) {
          finish(book, day, seat, now);
        } else if (seat.phase !== "open") {
          throw new Error("cutoff_reached");
        } else if (kind === "people") {
          seat.others = Math.max(0, seat.others + operation.delta);
          if (!Number.isSafeInteger(seat.others + 1)) throw new Error("人数超出范围");
          if (seat.joined) seat.index = Math.min(seat.index, seat.others);
        } else if (seat.lastOperation !== operation.operationId) {
          if (seat.paymentRevision !== operation.revision) throw new Error("payment_changed");
          const previous = seat.payment?.status === "prepaid" ? seat.payment : null;
          if (kind === "leave") {
            if (previous) {
              previous.status = "withdrawn";
              previous.creditCents = previous.walletUsedCents;
              previous.externalRefundCents = previous.externalPaidCents;
              previous.finalFeeCents = 0;
              walletChange(book, day, "withdraw", previous.creditCents, now);
            }
            seat.joined = false;
            seat.index = null;
          } else if (kind === "pay") {
            const q = quote(foodCents, previous, book.balanceCents, operation.useBalance);
            if (!Number.isSafeInteger(operation.maxExternalCents) || q.externalCents > operation.maxExternalCents) throw new Error("payment_changed");
            walletChange(book, day, previous ? "edit" : "prepay", q.refundWalletCents - q.walletCents, now);
            seat.payment = {
              status: "prepaid", prepaidCents: q.targetCents, foodCents,
              walletUsedCents: (previous?.walletUsedCents || 0) + q.walletCents - q.refundWalletCents,
              externalPaidCents: (previous?.externalPaidCents || 0) + q.externalCents - q.refundExternalCents,
              creditCents: q.refundWalletCents, externalRefundCents: q.refundExternalCents, finalFeeCents: null
            };
            if (!seat.joined) seat.index = seat.others;
            seat.joined = true;
            seat.foodCents = foodCents;
            seat.quantities = [...oldState.quantities];
            seat.stop = oldState.stop;
          } else {throw new Error("无效操作");}
          seat.paymentRevision++;
          seat.lastOperation = operation.operationId;
        }
        localStorage.setItem(key, JSON.stringify(book));
      }
      if (["pay","leave","people"].includes(kind) && now >= cutoffAt) throw new Error("cutoff_reached");
      return result(book, day);
    });
  }

  function reset() {
    return exclusively(() => {
      const remove = [legacyKey, receiptKey];
      for (let i = 0; i < localStorage.length; i++) {
        const name = localStorage.key(i);
        if (name?.startsWith(dailyPrefix)) remove.push(name);
      }
      remove.forEach(name => localStorage.removeItem(name));
      localStorage.removeItem(key);
    });
  }
  root.FoodBuddiesDemoWallet = {key, quote, preview, hasOverdue, run, reset};
})(window);

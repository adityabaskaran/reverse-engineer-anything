// Thali POS core: pure billing, menu, KOT, inventory and report logic.
// Runs unchanged in the browser (window.PosCore) and in Node (module.exports).
// Money is integer paise. Times are epoch milliseconds.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PosCore = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  "use strict";

  const SCHEMA = 1;
  const GST_BPS = 500; // 5% restaurant GST, split equally into CGST and SGST
  const CHANNELS = ["pos", "swiggy", "zomato"];
  const CHANNEL_UPLIFT_BPS = { pos: 0, swiggy: 1000, zomato: 1000 };
  const CHANNEL_COMMISSION_BPS = { swiggy: 2200, zomato: 2000 }; // demo rates
  const ROLE_RIGHTS = {
    owner: ["bill", "online", "kitchen", "menu", "stock", "reports", "audit", "bigdiscount", "void"],
    cashier: ["bill", "online", "kitchen", "stock"],
    kitchen: ["kitchen"],
  };
  const ACTIVE = ["open", "received", "accepted", "preparing", "ready", "dispatched"];

  class PosError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }
  const fail = (code, message) => {
    throw new PosError(code, message);
  };

  // ---------- helpers ----------
  let idSeq = 0;
  const uid = (p) => `${p}_${Date.now().toString(36)}${(idSeq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const rupees = (r) => Math.round(r * 100);
  const bps = (amount, rate) => Math.round((amount * rate) / 10000);
  const byId = (list, id) => list.find((x) => x.id === id);
  const can = (user, right) => !!user && (ROLE_RIGHTS[user.role] || []).includes(right);
  const formatINR = (paise) => {
    const neg = paise < 0;
    const s = (Math.abs(paise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${neg ? "-" : ""}₹${s}`;
  };
  const financialYear = (at) => {
    const d = new Date(at);
    const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    return `${String(y).slice(2)}-${String(y + 1).slice(2)}`;
  };
  const dayKey = (at) => {
    const d = new Date(at);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const startOfDay = (at) => {
    const d = new Date(at);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };

  function requireRight(state, right) {
    const user = byId(state.users, state.session.userId);
    if (!can(user, right)) fail("FORBIDDEN", "This needs an owner login.");
    return user;
  }
  function audit(state, action, detail, at) {
    const user = byId(state.users, state.session.userId);
    state.audit.unshift({ id: uid("a"), at: at ?? Date.now(), user: user ? user.name : "system", action, detail });
    if (state.audit.length > 500) state.audit.length = 500;
  }

  // ---------- menu & stock ----------
  function channelPrice(item, variant, channel) {
    const base = variant ? variant.price : item.price;
    const own = item.channelPrices && item.channelPrices[channel];
    if (own != null && !variant) return own;
    return base + bps(base, CHANNEL_UPLIFT_BPS[channel] || 0);
  }
  function recipeNeed(item, variant) {
    const mult = variant && variant.mult ? variant.mult : 1;
    return (item.recipe || []).map((r) => ({ rmId: r.rmId, qty: r.qty * mult }));
  }
  function stockShort(state, item, variant) {
    return recipeNeed(item, variant).filter((r) => {
      const rm = byId(state.rawMaterials, r.rmId);
      return !rm || rm.stock < r.qty;
    });
  }
  function itemStatus(state, item, channel) {
    if (!item.available) return { ok: false, why: "Switched off" };
    if (channel && channel !== "pos" && item.channels && item.channels[channel] === false)
      return { ok: false, why: `Off on ${channel}` };
    if (stockShort(state, item).length) return { ok: false, why: "Out of stock" };
    return { ok: true, why: "" };
  }
  function lowStock(state) {
    return state.rawMaterials.filter((rm) => rm.stock <= rm.low);
  }
  function moveStock(state, rmId, qty, kind, ref, at) {
    const rm = byId(state.rawMaterials, rmId);
    if (!rm) fail("NOT_FOUND", "Unknown raw material.");
    rm.stock = Math.round((rm.stock + qty) * 1000) / 1000;
    state.stockMoves.unshift({ id: uid("m"), at: at ?? Date.now(), rmId, qty, kind, ref: ref || "" });
    if (state.stockMoves.length > 2000) state.stockMoves.length = 2000;
  }
  function recordStock(state, { rmId, qty, kind, note }) {
    requireRight(state, "stock");
    if (!(qty > 0)) fail("BAD_QTY", "Enter a quantity above zero.");
    if (!["purchase", "wastage"].includes(kind)) fail("BAD_KIND", "Use purchase or wastage.");
    moveStock(state, rmId, kind === "wastage" ? -qty : qty, kind, note);
    const rm = byId(state.rawMaterials, rmId);
    audit(state, kind === "wastage" ? "Wastage" : "Stock in", `${rm.name} ${qty} ${rm.unit}${note ? ` (${note})` : ""}`);
  }
  function setItemAvailability(state, itemId, available) {
    requireRight(state, "online");
    const item = byId(state.items, itemId);
    item.available = available;
    audit(state, available ? "Item on" : "Item off", `${item.name} on all channels`);
  }
  function setItemPrice(state, itemId, pricePaise) {
    requireRight(state, "menu");
    if (!Number.isInteger(pricePaise) || pricePaise <= 0) fail("BAD_PRICE", "Price must be above zero.");
    const item = byId(state.items, itemId);
    const old = item.price;
    item.price = pricePaise;
    audit(state, "Price change", `${item.name} ${formatINR(old)} → ${formatINR(pricePaise)}`);
  }
  function addItem(state, { name, catId, price, veg, pack }) {
    requireRight(state, "menu");
    if (!name || !name.trim()) fail("BAD_NAME", "Give the item a name.");
    if (!Number.isInteger(price) || price <= 0) fail("BAD_PRICE", "Price must be above zero.");
    const item = { id: uid("i"), catId, name: name.trim(), price, veg: !!veg, pack: pack || 0, available: true, variants: null, addonGroupIds: [], recipe: [] };
    state.items.push(item);
    audit(state, "Item added", `${item.name} ${formatINR(price)}`);
    return item;
  }

  // ---------- orders ----------
  function newOrder(state, { type, tableId, channel = "pos", customer, at }) {
    if (!["dine_in", "takeaway", "delivery"].includes(type)) fail("BAD_TYPE", "Unknown order type.");
    if (type === "dine_in") {
      if (!byId(state.tables, tableId)) fail("NO_TABLE", "Pick a table.");
      const running = state.orders.find((o) => o.tableId === tableId && o.status === "open");
      if (running) return running;
    }
    state.counters.order += 1;
    const order = {
      id: uid("o"), no: state.counters.order, type, channel, tableId: type === "dine_in" ? tableId : null,
      status: channel === "pos" ? "open" : "received", lines: [], kots: [], discount: null, payments: [],
      invoiceNo: null, createdAt: at ?? Date.now(), settledAt: null, cancelReason: null, customer: customer || null,
      externalId: null, acceptBy: null, partnerTotals: null, timeline: [{ at: at ?? Date.now(), status: channel === "pos" ? "open" : "received" }],
    };
    state.orders.unshift(order);
    return order;
  }
  function lineUnit(line) {
    return line.unitPrice + line.addons.reduce((s, a) => s + a.price, 0);
  }
  function addLine(state, orderId, { itemId, variantId, addonIds = [], qty = 1, note = "" }) {
    const order = byId(state.orders, orderId);
    if (!order || order.status !== "open") fail("NOT_OPEN", "This order can no longer be changed.");
    const item = byId(state.items, itemId);
    if (!item) fail("NOT_FOUND", "Unknown item.");
    const variant = variantId ? byId(item.variants || [], variantId) : null;
    if (item.variants && item.variants.length && !variant) fail("NEED_VARIANT", "Pick a size.");
    const st = itemStatus(state, item, order.channel);
    if (!st.ok) fail("UNAVAILABLE", `${item.name}: ${st.why}.`);
    const addons = addonIds.map((aid) => {
      for (const g of state.addonGroups) {
        const a = byId(g.addons, aid);
        if (a) return { id: a.id, name: a.name, price: a.price };
      }
      return fail("NOT_FOUND", "Unknown add-on.");
    });
    const unitPrice = channelPrice(item, variant, order.channel);
    const same = order.lines.find((l) => l.itemId === itemId && l.variantId === (variant ? variant.id : null) && !l.kotNo && l.note === note && l.addons.map((a) => a.id).join() === addons.map((a) => a.id).join());
    if (same) {
      same.qty += qty;
      return same;
    }
    const line = { id: uid("l"), itemId, name: item.name, variantId: variant ? variant.id : null, variantName: variant ? variant.name : "", addons, qty, unitPrice, note, kotNo: null, pack: item.pack || 0 };
    order.lines.push(line);
    return line;
  }
  function changeQty(state, orderId, lineId, delta) {
    const order = byId(state.orders, orderId);
    if (!order || order.status !== "open") fail("NOT_OPEN", "This order can no longer be changed.");
    const line = byId(order.lines, lineId);
    if (line.kotNo && delta < 0) {
      requireRight(state, "void");
      audit(state, "Void after KOT", `#${order.no} ${line.name} x${-delta}`);
    }
    line.qty += delta;
    if (line.qty <= 0) order.lines = order.lines.filter((l) => l !== line);
  }
  function setDiscount(state, orderId, discount) {
    const order = byId(state.orders, orderId);
    if (!order || order.status !== "open") fail("NOT_OPEN", "This order can no longer be changed.");
    if (!discount) {
      order.discount = null;
      return;
    }
    const { kind, value, reason } = discount;
    if (!reason || !reason.trim()) fail("NEED_REASON", "Give a reason for the discount.");
    if (!(value > 0)) fail("BAD_DISCOUNT", "Enter a discount above zero.");
    if (kind === "pct" && value > 100) fail("BAD_DISCOUNT", "A discount cannot be above 100%.");
    const pct = kind === "pct" ? value : (value * 100) / Math.max(1, subtotalOf(order));
    if (pct > 20) requireRight(state, "bigdiscount");
    order.discount = { kind, value, reason: reason.trim() };
    audit(state, "Discount", `#${order.no} ${kind === "pct" ? `${value}%` : formatINR(value)} – ${reason.trim()}`);
  }
  function subtotalOf(order) {
    return order.lines.reduce((s, l) => s + lineUnit(l) * l.qty, 0);
  }
  function totals(order) {
    if (order.partnerTotals) return order.partnerTotals;
    const subtotal = subtotalOf(order);
    let discount = 0;
    if (order.discount) discount = order.discount.kind === "pct" ? bps(subtotal, order.discount.value * 100) : Math.min(order.discount.value, subtotal);
    const packaging = order.type === "dine_in" ? 0 : order.lines.reduce((s, l) => s + (l.pack || 0) * l.qty, 0);
    const taxable = subtotal - discount + packaging;
    const cgst = bps(taxable, GST_BPS / 2);
    const sgst = bps(taxable, GST_BPS / 2);
    const exact = taxable + cgst + sgst;
    const grand = Math.round(exact / 100) * 100;
    return { subtotal, discount, packaging, taxable, cgst, sgst, roundOff: grand - exact, grand };
  }
  function sendKot(state, orderId, at) {
    const order = byId(state.orders, orderId);
    const fresh = order.lines.filter((l) => !l.kotNo);
    if (!fresh.length) fail("NOTHING_NEW", "No new items to send to the kitchen.");
    state.counters.kot += 1;
    const kot = { no: state.counters.kot, at: at ?? Date.now(), lines: fresh.map((l) => ({ name: l.name, variantName: l.variantName, qty: l.qty, note: l.note, addons: l.addons.map((a) => a.name) })), status: "new", isModification: order.kots.length > 0 };
    fresh.forEach((l) => (l.kotNo = kot.no));
    order.kots.push(kot);
    return kot;
  }
  function bumpKot(state, orderId, kotNo) {
    requireRight(state, "kitchen");
    const order = byId(state.orders, orderId);
    const kot = order.kots.find((k) => k.no === kotNo);
    kot.status = "ready";
    kot.readyAt = Date.now();
    if (order.channel !== "pos" && order.kots.every((k) => k.status === "ready") && order.status === "preparing") setStatus(state, order, "ready");
  }
  function consume(state, order, at) {
    for (const l of order.lines) {
      const item = byId(state.items, l.itemId);
      if (!item) continue;
      const variant = l.variantId ? byId(item.variants || [], l.variantId) : null;
      for (const r of recipeNeed(item, variant)) moveStock(state, r.rmId, -r.qty * l.qty, "sale", `#${order.no}`, at);
    }
  }
  function nextInvoice(state, at) {
    const fy = financialYear(at);
    if (state.counters.invoice.fy !== fy) state.counters.invoice = { fy, next: 1 };
    const no = `${state.outlet.invoicePrefix}/${fy}/${String(state.counters.invoice.next).padStart(5, "0")}`;
    state.counters.invoice.next += 1;
    return no;
  }
  function settle(state, orderId, payments, at) {
    requireRight(state, "bill");
    const order = byId(state.orders, orderId);
    if (!order || order.status !== "open") fail("NOT_OPEN", "This order is already closed.");
    if (!order.lines.length) fail("EMPTY", "Add items before taking payment.");
    const t = totals(order);
    const clean = payments.filter((p) => p.amount > 0);
    if (!clean.every((p) => ["cash", "upi", "card"].includes(p.mode))) fail("BAD_MODE", "Unknown payment mode.");
    const paid = clean.reduce((s, p) => s + p.amount, 0);
    const cashPaid = clean.filter((p) => p.mode === "cash").reduce((s, p) => s + p.amount, 0);
    if (paid < t.grand) fail("SHORT", `${formatINR(t.grand - paid)} still to collect.`);
    const change = paid - t.grand;
    if (change > cashPaid) fail("OVERPAID", "Only cash can be over-tendered.");
    if (order.lines.some((l) => !l.kotNo)) sendKot(state, orderId, at);
    const when = at ?? Date.now();
    order.payments = clean.map((p) => ({ ...p }));
    order.change = change;
    order.invoiceNo = nextInvoice(state, when);
    order.status = "settled";
    order.settledAt = when;
    order.timeline.push({ at: when, status: "settled" });
    consume(state, order, when);
    return order;
  }
  function cancelOrder(state, orderId, reason, at) {
    const order = byId(state.orders, orderId);
    if (!ACTIVE.includes(order.status)) fail("NOT_OPEN", "This order is already closed.");
    if (!reason || !reason.trim()) fail("NEED_REASON", "Give a reason to cancel.");
    if (order.kots.length && order.channel === "pos") requireRight(state, "void");
    if (order.channel === "zomato" && order.status === "dispatched") fail("TOO_LATE", "Zomato orders cannot be cancelled after pickup.");
    const target = order.status === "received" ? "rejected" : "cancelled";
    order.cancelReason = reason.trim();
    setStatus(state, order, target, at);
    audit(state, target === "rejected" ? "Rejected" : "Cancelled", `#${order.no} ${order.channel} – ${reason.trim()}`, at);
  }
  function splitOrder(state, orderId, lineIds) {
    const order = byId(state.orders, orderId);
    if (!order || order.status !== "open") fail("NOT_OPEN", "This order can no longer be changed.");
    if (!lineIds.length || lineIds.length >= order.lines.length) fail("BAD_SPLIT", "Pick some, not all, items for the new bill.");
    state.counters.order += 1;
    const moved = order.lines.filter((l) => lineIds.includes(l.id));
    order.lines = order.lines.filter((l) => !lineIds.includes(l.id));
    const copy = { ...order, id: uid("o"), no: state.counters.order, lines: moved, kots: [], discount: null, payments: [], timeline: [{ at: Date.now(), status: "open" }], splitFrom: order.no };
    state.orders.unshift(copy);
    audit(state, "Split bill", `#${order.no} → #${copy.no}`);
    return copy;
  }
  function mergeOrders(state, targetId, sourceId) {
    const target = byId(state.orders, targetId);
    const source = byId(state.orders, sourceId);
    if (!target || !source || target.status !== "open" || source.status !== "open" || target === source) fail("BAD_MERGE", "Both tables need a running order.");
    target.lines.push(...source.lines);
    target.kots.push(...source.kots);
    source.lines = [];
    source.status = "merged";
    source.mergedInto = target.no;
    audit(state, "Merge tables", `${source.tableId || `#${source.no}`} → ${target.tableId || `#${target.no}`}`);
  }

  // ---------- aggregator (simulated partner intake) ----------
  const FLOW = ["received", "accepted", "preparing", "ready", "dispatched", "completed"];
  function setStatus(state, order, status, at) {
    const when = at ?? Date.now();
    if (FLOW.includes(status) && FLOW.includes(order.status) && FLOW.indexOf(status) <= FLOW.indexOf(order.status)) return false; // ignore moves backwards
    order.status = status;
    order.timeline.push({ at: when, status });
    if (status === "completed") {
      order.settledAt = when;
      order.invoiceNo = nextInvoice(state, when);
      consume(state, order, when);
    }
    return true;
  }
  function intakePartnerOrder(state, payload, at) {
    const when = at ?? Date.now();
    const dupe = state.orders.find((o) => o.channel === payload.channel && o.externalId === payload.externalId);
    if (dupe) return dupe; // idempotent webhook
    const order = newOrder(state, { type: "delivery", channel: payload.channel, customer: payload.customer, at: when });
    order.externalId = payload.externalId;
    order.acceptBy = when + (payload.acceptWithinSec || 180) * 1000;
    for (const p of payload.items) {
      const item = state.items.find((i) => i.id === p.itemId);
      const variant = item && p.variantId ? byId(item.variants || [], p.variantId) : null;
      order.lines.push({ id: uid("l"), itemId: item ? item.id : null, name: item ? item.name : p.name, unmapped: !item, variantId: variant ? variant.id : null, variantName: variant ? variant.name : "", addons: [], qty: p.qty, unitPrice: p.price, note: p.note || "", kotNo: null, pack: item ? item.pack || 0 : 0 });
    }
    // Partner totals are kept exactly as sent, never recalculated.
    order.partnerTotals = payload.totals || totalsAsSent(order);
    order.payments = [{ mode: "prepaid_by_channel", amount: order.partnerTotals.grand }];
    order.rider = null;
    return order;
  }
  function totalsAsSent(order) {
    const tmp = { ...order, partnerTotals: null, discount: null };
    return totals(tmp);
  }
  function acceptPartner(state, orderId, prepMin, at) {
    requireRight(state, "online");
    const order = byId(state.orders, orderId);
    if (order.status !== "received") fail("BAD_STATE", "Only new orders can be accepted.");
    order.prepMin = prepMin || 15;
    setStatus(state, order, "accepted", at);
    sendKot(state, orderId, at);
    setStatus(state, order, "preparing", at);
  }
  function advancePartner(state, orderId, at) {
    requireRight(state, "online");
    const order = byId(state.orders, orderId);
    const next = { preparing: "ready", ready: "dispatched", dispatched: "completed" }[order.status];
    if (!next) fail("BAD_STATE", "Nothing to move forward.");
    if (next === "ready") order.kots.forEach((k) => (k.status = "ready"));
    if (next === "dispatched" && !order.rider) order.rider = { name: "Demo rider", status: "picked up" };
    setStatus(state, order, next, at);
  }
  function samplePartnerPayload(state, channel, rand = Math.random) {
    const pool = state.items.filter((i) => itemStatus(state, i, channel).ok);
    const n = 1 + Math.floor(rand() * 3);
    const items = [];
    for (let k = 0; k < n && pool.length; k++) {
      const item = pool[Math.floor(rand() * pool.length)];
      const variant = item.variants ? item.variants[item.variants.length - 1] : null;
      if (items.some((x) => x.itemId === item.id)) continue;
      items.push({ itemId: item.id, variantId: variant ? variant.id : null, qty: 1 + Math.floor(rand() * 2), price: channelPrice(item, variant, channel), name: item.name });
    }
    const names = ["Ananya", "Rohit", "Meera", "Kabir", "Ishaan", "Priya", "Arjun", "Sana"];
    return {
      channel,
      externalId: `${channel === "swiggy" ? "SWG" : "ZMT"}-${Math.floor(1e8 + rand() * 9e8)}`,
      customer: { name: names[Math.floor(rand() * names.length)], note: "Sample customer" },
      items,
      acceptWithinSec: channel === "swiggy" ? 180 : 240,
    };
  }

  // ---------- reports ----------
  function closedIn(state, from, to) {
    return state.orders.filter((o) => (o.status === "settled" || o.status === "completed") && o.settledAt >= from && o.settledAt < to);
  }
  function dayEnd(state, from, to) {
    const orders = closedIn(state, from, to);
    const sum = (list, f) => list.reduce((s, o) => s + f(o), 0);
    const t = (o) => totals(o);
    const byChannel = CHANNELS.map((c) => {
      const os = orders.filter((o) => o.channel === c);
      return { channel: c, orders: os.length, sales: sum(os, (o) => t(o).grand) };
    });
    const modes = {};
    for (const o of orders) for (const p of o.payments) modes[p.mode] = (modes[p.mode] || 0) + p.amount - (p.mode === "cash" ? o.change || 0 : 0);
    const cancelled = state.orders.filter((o) => ["cancelled", "rejected"].includes(o.status) && o.timeline[o.timeline.length - 1].at >= from && o.timeline[o.timeline.length - 1].at < to);
    return {
      orders: orders.length,
      gross: sum(orders, (o) => t(o).subtotal),
      discount: sum(orders, (o) => t(o).discount),
      packaging: sum(orders, (o) => t(o).packaging),
      taxable: sum(orders, (o) => t(o).taxable),
      cgst: sum(orders, (o) => t(o).cgst),
      sgst: sum(orders, (o) => t(o).sgst),
      roundOff: sum(orders, (o) => t(o).roundOff),
      net: sum(orders, (o) => t(o).grand),
      avgBill: orders.length ? Math.round(sum(orders, (o) => t(o).grand) / orders.length) : 0,
      byChannel,
      byMode: Object.entries(modes).map(([mode, amount]) => ({ mode, amount })).sort((a, b) => b.amount - a.amount),
      cancelled: cancelled.map((o) => ({ no: o.no, channel: o.channel, status: o.status, reason: o.cancelReason, value: totals(o).grand })),
    };
  }
  function itemSales(state, from, to) {
    const rows = {};
    for (const o of closedIn(state, from, to))
      for (const l of o.lines) {
        const key = `${l.name}${l.variantName ? ` (${l.variantName})` : ""}`;
        rows[key] = rows[key] || { name: key, qty: 0, amount: 0 };
        rows[key].qty += l.qty;
        rows[key].amount += lineUnit(l) * l.qty;
      }
    return Object.values(rows).sort((a, b) => b.amount - a.amount);
  }
  function dailySeries(state, days, now) {
    const out = [];
    const today = startOfDay(now ?? Date.now());
    for (let i = days - 1; i >= 0; i--) {
      const from = new Date(today);
      from.setDate(from.getDate() - i);
      const to = new Date(from);
      to.setDate(to.getDate() + 1);
      const r = dayEnd(state, from.getTime(), to.getTime());
      out.push({ day: dayKey(from.getTime()), net: r.net, orders: r.orders, byChannel: r.byChannel });
    }
    return out;
  }
  function payouts(state, from, to) {
    return closedIn(state, from, to)
      .filter((o) => o.channel !== "pos")
      .map((o) => {
        const t = totals(o);
        const commission = bps(t.subtotal, CHANNEL_COMMISSION_BPS[o.channel]);
        const expected = t.grand - commission - bps(commission, 1800);
        return { no: o.no, channel: o.channel, externalId: o.externalId, billed: t.grand, commission, expected };
      });
  }
  function toCsv(rows) {
    if (!rows.length) return "";
    const cols = Object.keys(rows[0]);
    const esc = (v) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
  }

  // ---------- session ----------
  function pinLogin(state, pin) {
    const user = state.users.find((u) => u.pin === String(pin));
    if (!user) fail("BAD_PIN", "That PIN did not match a staff member.");
    state.session.userId = user.id;
    audit(state, "Login", `${user.name} (${user.role})`);
    return user;
  }
  function logout(state) {
    state.session.userId = null;
  }

  return {
    SCHEMA, GST_BPS, CHANNELS, CHANNEL_COMMISSION_BPS, ROLE_RIGHTS, ACTIVE, PosError,
    rupees, formatINR, financialYear, dayKey, startOfDay, byId, can, uid,
    channelPrice, itemStatus, lowStock, stockShort, recordStock, moveStock, setItemAvailability, setItemPrice, addItem,
    newOrder, addLine, changeQty, setDiscount, totals, lineUnit, sendKot, bumpKot, settle, cancelOrder, splitOrder, mergeOrders,
    intakePartnerOrder, acceptPartner, advancePartner, samplePartnerPayload, setStatus,
    dayEnd, itemSales, dailySeries, payouts, toCsv, pinLogin, logout, audit,
  };
});

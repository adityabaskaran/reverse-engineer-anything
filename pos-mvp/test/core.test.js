const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/core.js");
const { seed, baseState } = require("../src/seed.js");

const NOW = new Date(2026, 11, 10, 20, 0).getTime();

function fresh(role = "owner") {
  const s = baseState();
  s.session.userId = s.users.find((u) => u.role === role).id;
  return s;
}

test("dine-in bill: GST 2.5% + 2.5%, no packaging, rounded to the rupee", () => {
  const s = fresh();
  const o = C.newOrder(s, { type: "dine_in", tableId: "T1" });
  C.addLine(s, o.id, { itemId: "i_butter_chicken", variantId: "v_bc_f" }); // 340
  C.addLine(s, o.id, { itemId: "i_butter_naan", qty: 3 }); // 180
  const t = C.totals(o);
  assert.equal(t.subtotal, 52000);
  assert.equal(t.packaging, 0);
  assert.equal(t.cgst, 1300);
  assert.equal(t.sgst, 1300);
  assert.equal(t.grand, 54600);
  assert.equal(t.roundOff, 0);
});

test("takeaway adds taxable packaging; discount applies before tax", () => {
  const s = fresh();
  const o = C.newOrder(s, { type: "takeaway" });
  C.addLine(s, o.id, { itemId: "i_chicken_biryani", addonIds: ["a_raita"] }); // 320 + 40, pack 20
  C.setDiscount(s, o.id, { kind: "pct", value: 10, reason: "Regular" });
  const t = C.totals(o);
  assert.equal(t.subtotal, 36000);
  assert.equal(t.discount, 3600);
  assert.equal(t.packaging, 2000);
  assert.equal(t.taxable, 34400);
  assert.equal(t.cgst, 860);
  assert.equal(t.grand, Math.round((34400 + 1720) / 100) * 100);
});

test("same table reuses the running order", () => {
  const s = fresh();
  const a = C.newOrder(s, { type: "dine_in", tableId: "T3" });
  const b = C.newOrder(s, { type: "dine_in", tableId: "T3" });
  assert.equal(a, b);
});

test("KOTs only carry new lines and later ones are marked as modifications", () => {
  const s = fresh();
  const o = C.newOrder(s, { type: "dine_in", tableId: "T1" });
  C.addLine(s, o.id, { itemId: "i_paneer_tikka" });
  const k1 = C.sendKot(s, o.id);
  C.addLine(s, o.id, { itemId: "i_masala_chai", qty: 2 });
  const k2 = C.sendKot(s, o.id);
  assert.equal(k1.lines.length, 1);
  assert.deepEqual(k2.lines.map((l) => l.name), ["Masala chai"]);
  assert.equal(k2.isModification, true);
  assert.throws(() => C.sendKot(s, o.id), { code: "NOTHING_NEW" });
});

test("settle: split tender, cash change, gapless invoice per FY, stock deducted", () => {
  const s = fresh("cashier");
  const before = C.byId(s.rawMaterials, "rm_paneer").stock;
  const o = C.newOrder(s, { type: "dine_in", tableId: "T1" });
  C.addLine(s, o.id, { itemId: "i_paneer_tikka", qty: 2 }); // 520 -> 546
  assert.throws(() => C.settle(s, o.id, [{ mode: "upi", amount: 10000 }], NOW), { code: "SHORT" });
  C.settle(s, o.id, [{ mode: "upi", amount: 40000 }, { mode: "cash", amount: 20000 }], NOW);
  assert.equal(o.status, "settled");
  assert.equal(o.change, 5400);
  assert.equal(o.invoiceNo, "SRK/26-27/00001");
  assert.equal(o.kots.length, 1, "unsent lines get a KOT on settle");
  assert.equal(C.byId(s.rawMaterials, "rm_paneer").stock, Math.round((before - 0.4) * 1000) / 1000);
  const o2 = C.newOrder(s, { type: "takeaway" });
  C.addLine(s, o2.id, { itemId: "i_lime_soda" });
  C.settle(s, o2.id, [{ mode: "card", amount: C.totals(o2).grand }], NOW);
  assert.equal(o2.invoiceNo, "SRK/26-27/00002");
  const april = new Date(2027, 3, 1, 12).getTime();
  const o3 = C.newOrder(s, { type: "takeaway" });
  C.addLine(s, o3.id, { itemId: "i_lime_soda" });
  C.settle(s, o3.id, [{ mode: "card", amount: C.totals(o3).grand }], april);
  assert.equal(o3.invoiceNo, "SRK/27-28/00001");
});

test("card cannot be over-tendered", () => {
  const s = fresh();
  const o = C.newOrder(s, { type: "takeaway" });
  C.addLine(s, o.id, { itemId: "i_lime_soda" });
  assert.throws(() => C.settle(s, o.id, [{ mode: "card", amount: 50000 }]), { code: "OVERPAID" });
});

test("cashier limits: big discount, void after KOT and menu edits need the owner", () => {
  const s = fresh("cashier");
  const o = C.newOrder(s, { type: "dine_in", tableId: "T1" });
  const line = C.addLine(s, o.id, { itemId: "i_paneer_tikka" });
  assert.throws(() => C.setDiscount(s, o.id, { kind: "pct", value: 30, reason: "x" }), { code: "FORBIDDEN" });
  C.setDiscount(s, o.id, { kind: "pct", value: 10, reason: "Regular" });
  C.sendKot(s, o.id);
  assert.throws(() => C.changeQty(s, o.id, line.id, -1), { code: "FORBIDDEN" });
  assert.throws(() => C.cancelOrder(s, o.id, "Changed mind"), { code: "FORBIDDEN" });
  assert.throws(() => C.setItemPrice(s, "i_kulfi", 12000), { code: "FORBIDDEN" });
  assert.ok(s.audit.some((a) => a.action === "Discount"));
});

test("recipe shortage switches an item off automatically", () => {
  const s = fresh();
  C.byId(s.rawMaterials, "rm_mango").stock = 0.01;
  const item = C.byId(s.items, "i_mango_lassi");
  assert.equal(C.itemStatus(s, item).ok, false);
  const o = C.newOrder(s, { type: "takeaway" });
  assert.throws(() => C.addLine(s, o.id, { itemId: "i_mango_lassi" }), { code: "UNAVAILABLE" });
  C.recordStock(s, { rmId: "rm_mango", qty: 2, kind: "purchase" });
  assert.equal(C.itemStatus(s, item).ok, true);
  C.recordStock(s, { rmId: "rm_mango", qty: 1, kind: "wastage", note: "Spoilt" });
  assert.equal(C.byId(s.rawMaterials, "rm_mango").stock, 1.01);
});

test("split bill moves chosen lines; merge folds one table into another", () => {
  const s = fresh();
  const a = C.newOrder(s, { type: "dine_in", tableId: "T1" });
  const l1 = C.addLine(s, a.id, { itemId: "i_paneer_tikka" });
  C.addLine(s, a.id, { itemId: "i_kulfi" });
  const b = C.splitOrder(s, a.id, [l1.id]);
  assert.equal(a.lines.length, 1);
  assert.equal(b.lines[0].name, "Paneer tikka");
  const c = C.newOrder(s, { type: "dine_in", tableId: "T4" });
  C.addLine(s, c.id, { itemId: "i_masala_chai" });
  C.mergeOrders(s, a.id, c.id);
  assert.equal(c.status, "merged");
  assert.equal(a.lines.length, 2);
});

test("partner orders: idempotent intake, accept creates KOT, no backwards moves, Zomato cancel rule", () => {
  const s = fresh();
  const payload = { channel: "zomato", externalId: "ZMT-1", items: [{ itemId: "i_veg_biryani", qty: 1, price: 28600 }, { name: "Unknown combo", qty: 1, price: 10000 }] };
  const o = C.intakePartnerOrder(s, payload, NOW);
  assert.equal(C.intakePartnerOrder(s, payload, NOW), o);
  assert.equal(s.orders.length, 1);
  assert.equal(o.lines[1].unmapped, true);
  assert.equal(o.payments[0].mode, "prepaid_by_channel");
  C.acceptPartner(s, o.id, 15, NOW);
  assert.equal(o.status, "preparing");
  assert.equal(o.kots.length, 1);
  C.advancePartner(s, o.id); // ready
  C.advancePartner(s, o.id); // dispatched
  assert.equal(C.setStatus(s, o, "accepted"), false);
  assert.throws(() => C.cancelOrder(s, o.id, "late"), { code: "TOO_LATE" });
  C.advancePartner(s, o.id);
  assert.equal(o.status, "completed");
  assert.match(o.invoiceNo, /^SRK\//);
});

test("seeded demo: a week of history, live floor and stock alerts", () => {
  const s = seed(NOW);
  const day = C.startOfDay(NOW);
  const yesterday = C.dayEnd(s, day - 86400000, day);
  assert.ok(yesterday.orders > 15);
  assert.equal(yesterday.byChannel.reduce((a, c) => a + c.sales, 0), yesterday.net);
  assert.equal(yesterday.taxable + yesterday.cgst + yesterday.sgst + yesterday.roundOff, yesterday.net);
  const live = s.orders.filter((o) => C.ACTIVE.includes(o.status));
  assert.deepEqual(live.map((o) => o.status).sort(), ["open", "open", "open", "preparing", "received"]);
  assert.ok(C.lowStock(s).some((m) => m.id === "rm_paneer"));
  assert.equal(C.itemStatus(s, C.byId(s.items, "i_mango_lassi")).ok, false);
  assert.equal(s.session.userId, null);
  const csv = C.toCsv(C.itemSales(s, day - 7 * 86400000, day));
  assert.match(csv.split("\n")[0], /^name,qty,amount$/);
});

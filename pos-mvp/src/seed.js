// Demo restaurant, menu, stock and a week of made-up sales history.
// Everything here is sample data; none of it comes from a real outlet.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./core.js"));
  else root.PosSeed = factory(root.PosCore);
})(typeof globalThis === "undefined" ? this : globalThis, function (C) {
  "use strict";
  const r = C.rupees;

  function rng(seed) {
    let s = seed % 2147483647 || 1;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  }

  function baseState() {
    const rawMaterials = [
      ["rm_rice", "Basmati rice", "kg", 18, 4],
      ["rm_chicken", "Chicken", "kg", 9, 3],
      ["rm_paneer", "Paneer", "kg", 4.5, 1.5],
      ["rm_dal", "Black dal", "kg", 6, 1.5],
      ["rm_flour", "Maida / atta", "kg", 22, 5],
      ["rm_butter", "Butter", "kg", 3.2, 1],
      ["rm_cream", "Fresh cream", "l", 2.4, 1],
      ["rm_milk", "Milk", "l", 12, 4],
      ["rm_tea", "Tea leaves", "kg", 0.9, 0.25],
      ["rm_mango", "Mango pulp", "l", 1.1, 1.5],
      ["rm_veg", "Mixed vegetables", "kg", 10, 3],
      ["rm_box", "Packing box", "pcs", 140, 40],
    ].map(([id, name, unit, stock, low]) => ({ id, name, unit, stock, low }));

    const categories = [
      ["c_starters", "Starters"],
      ["c_mains", "Mains"],
      ["c_rice", "Rice & biryani"],
      ["c_breads", "Breads"],
      ["c_drinks", "Drinks"],
      ["c_desserts", "Desserts"],
    ].map(([id, name]) => ({ id, name }));

    const half = (id, p) => [
      { id: `${id}_h`, name: "Half", price: r(p[0]), mult: 0.6 },
      { id: `${id}_f`, name: "Full", price: r(p[1]), mult: 1 },
    ];
    const item = (id, catId, name, price, veg, recipe, extra = {}) => ({
      id, catId, name, price: r(price), veg, pack: r(extra.pack ?? 10), available: true,
      variants: extra.variants || null, addonGroupIds: extra.addons || [], recipe, channels: { swiggy: true, zomato: true },
    });
    const items = [
      item("i_paneer_tikka", "c_starters", "Paneer tikka", 260, true, [{ rmId: "rm_paneer", qty: 0.2 }]),
      item("i_chicken_65", "c_starters", "Chicken 65", 290, false, [{ rmId: "rm_chicken", qty: 0.25 }]),
      item("i_veg_manchurian", "c_starters", "Veg manchurian", 220, true, [{ rmId: "rm_veg", qty: 0.25 }]),
      item("i_hara_kebab", "c_starters", "Hara bhara kebab", 210, true, [{ rmId: "rm_veg", qty: 0.2 }]),
      item("i_butter_chicken", "c_mains", "Butter chicken", 340, false, [{ rmId: "rm_chicken", qty: 0.25 }, { rmId: "rm_butter", qty: 0.04 }, { rmId: "rm_cream", qty: 0.05 }], { variants: half("v_bc", [220, 340]), pack: 15 }),
      item("i_paneer_bm", "c_mains", "Paneer butter masala", 290, true, [{ rmId: "rm_paneer", qty: 0.2 }, { rmId: "rm_butter", qty: 0.03 }, { rmId: "rm_cream", qty: 0.04 }], { variants: half("v_pbm", [190, 290]), pack: 15 }),
      item("i_dal_makhani", "c_mains", "Dal makhani", 240, true, [{ rmId: "rm_dal", qty: 0.15 }, { rmId: "rm_butter", qty: 0.03 }, { rmId: "rm_cream", qty: 0.03 }], { pack: 15 }),
      item("i_veg_kadai", "c_mains", "Kadai vegetable", 230, true, [{ rmId: "rm_veg", qty: 0.3 }], { pack: 15 }),
      item("i_chicken_biryani", "c_rice", "Chicken biryani", 320, false, [{ rmId: "rm_rice", qty: 0.18 }, { rmId: "rm_chicken", qty: 0.2 }], { addons: ["g_biryani"], pack: 20 }),
      item("i_veg_biryani", "c_rice", "Veg biryani", 260, true, [{ rmId: "rm_rice", qty: 0.18 }, { rmId: "rm_veg", qty: 0.15 }], { addons: ["g_biryani"], pack: 20 }),
      item("i_jeera_rice", "c_rice", "Jeera rice", 170, true, [{ rmId: "rm_rice", qty: 0.15 }]),
      item("i_butter_naan", "c_breads", "Butter naan", 60, true, [{ rmId: "rm_flour", qty: 0.08 }, { rmId: "rm_butter", qty: 0.01 }], { pack: 0 }),
      item("i_garlic_naan", "c_breads", "Garlic naan", 70, true, [{ rmId: "rm_flour", qty: 0.08 }], { pack: 0 }),
      item("i_tandoori_roti", "c_breads", "Tandoori roti", 30, true, [{ rmId: "rm_flour", qty: 0.06 }], { pack: 0 }),
      item("i_masala_chai", "c_drinks", "Masala chai", 40, true, [{ rmId: "rm_milk", qty: 0.12 }, { rmId: "rm_tea", qty: 0.005 }], { pack: 5 }),
      item("i_mango_lassi", "c_drinks", "Mango lassi", 120, true, [{ rmId: "rm_milk", qty: 0.15 }, { rmId: "rm_mango", qty: 0.08 }], { pack: 5 }),
      item("i_lime_soda", "c_drinks", "Fresh lime soda", 90, true, [], { pack: 5 }),
      item("i_gulab_jamun", "c_desserts", "Gulab jamun (2 pc)", 90, true, [{ rmId: "rm_milk", qty: 0.05 }], { pack: 5 }),
      item("i_kulfi", "c_desserts", "Malai kulfi", 110, true, [{ rmId: "rm_milk", qty: 0.12 }], { pack: 5 }),
    ];
    const addonGroups = [
      { id: "g_biryani", name: "Biryani extras", addons: [
        { id: "a_raita", name: "Extra raita", price: r(40) },
        { id: "a_salan", name: "Mirchi salan", price: r(50) },
        { id: "a_egg", name: "Boiled egg", price: r(30) },
      ] },
    ];
    const tables = ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "P1", "P2"].map((id, i) => ({ id, name: id, seats: id.startsWith("P") ? 6 : i % 3 === 0 ? 2 : 4, area: id.startsWith("P") ? "Patio" : "Hall" }));

    return {
      schema: C.SCHEMA,
      outlet: {
        name: "Spice Route Kitchen", tagline: "Demo outlet", address: "12 Sample Street, Indiranagar, Bengaluru",
        gstin: "29AAAAA0000A1Z5", fssai: "00000000000000", invoicePrefix: "SRK", phone: "080-5550-0123",
      },
      users: [
        { id: "u_owner", name: "Neha (owner)", role: "owner", pin: "1234" },
        { id: "u_cashier", name: "Ravi (cashier)", role: "cashier", pin: "1111" },
        { id: "u_kitchen", name: "Kitchen screen", role: "kitchen", pin: "2222" },
      ],
      session: { userId: null },
      categories, items, addonGroups, tables, rawMaterials,
      orders: [], stockMoves: [], audit: [],
      counters: { order: 1000, kot: 0, invoice: { fy: "", next: 1 } },
    };
  }

  // Replays a believable week through the real core functions, so reports and
  // stock movements come out of the same code paths the app uses.
  function seed(now = Date.now(), seedNo = 20261210) {
    const s = baseState();
    const rand = rng(seedNo);
    s.session.userId = "u_owner";
    const today = C.startOfDay(now);
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const restock = () => s.rawMaterials.forEach((m) => { if (m.stock < m.low * 3) C.moveStock(s, m.id, m.low * 4, "purchase", "Weekly supplier", undefined); });

    for (let d = 7; d >= 0; d--) {
      const dayStart = today - d * 86400000;
      // Past days trade 11:00 to 22:00. Today trades from 11:00, or from
      // midnight when the demo is opened early, so "today" is never empty.
      const open = d > 0 || new Date(now).getHours() >= 13 ? dayStart + 11 * 3600000 : dayStart;
      const close = d > 0 ? dayStart + 22 * 3600000 : now - 5 * 60000;
      const hours = Math.max(0, (close - open) / 3600000);
      const count = d === 0 ? Math.round(Math.min(hours, 11) * 2.4) : 22 + Math.floor(rand() * 14) + (new Date(dayStart).getDay() % 6 === 0 ? 10 : 0);
      restock();
      for (let k = 0; k < count; k++) {
        const at = open + Math.floor(rand() * (close - open));
        const ch = rand();
        if (ch < 0.32) {
          const channel = ch < 0.17 ? "swiggy" : "zomato";
          const o = C.intakePartnerOrder(s, C.samplePartnerPayload(s, channel, rand), at);
          if (rand() < 0.05) { C.cancelOrder(s, o.id, pick(["Item out of stock", "Kitchen overloaded"]), at + 60000); continue; }
          C.acceptPartner(s, o.id, 15, at + 40000);
          C.advancePartner(s, o.id, at + 15 * 60000);
          C.advancePartner(s, o.id, at + 22 * 60000);
          C.advancePartner(s, o.id, at + 50 * 60000);
          continue;
        }
        const type = rand() < 0.6 ? "dine_in" : "takeaway";
        const o = C.newOrder(s, { type, tableId: type === "dine_in" ? pick(s.tables).id : null, at });
        const n = 1 + Math.floor(rand() * 4);
        for (let j = 0; j < n; j++) {
          const it = pick(s.items.filter((i) => C.itemStatus(s, i, "pos").ok));
          if (!it) break;
          const v = it.variants ? pick(it.variants) : null;
          C.addLine(s, o.id, { itemId: it.id, variantId: v && v.id, qty: 1 + Math.floor(rand() * 2), addonIds: it.addonGroupIds.length && rand() < 0.3 ? ["a_raita"] : [] });
        }
        if (!o.lines.length) { s.orders.shift(); continue; }
        if (rand() < 0.08) C.setDiscount(s, o.id, { kind: "pct", value: 10, reason: "Regular customer" });
        C.sendKot(s, o.id, at + 60000);
        if (rand() < 0.03) { C.cancelOrder(s, o.id, "Guest left before food arrived", at + 20 * 60000); continue; }
        const g = C.totals(o).grand;
        const m = rand();
        const pay = m < 0.45 ? [{ mode: "upi", amount: g }] : m < 0.75 ? [{ mode: "cash", amount: Math.ceil(g / 10000) * 10000 }] : m < 0.93 ? [{ mode: "card", amount: g }] : [{ mode: "cash", amount: Math.round(g / 200) * 100 }, { mode: "upi", amount: g - Math.round(g / 200) * 100 }];
        C.settle(s, o.id, pay, at + (25 + Math.floor(rand() * 40)) * 60000);
      }
    }
    s.orders.sort((a, b) => b.createdAt - a.createdAt);
    s.audit = [];
    s.stockMoves = s.stockMoves.slice(0, 300);
    liveFloor(s, now, rand);
    s.session.userId = null;
    return s;
  }

  // What the floor looks like right now: two running tables, a takeaway on
  // hold, one Swiggy order waiting and one Zomato order in the kitchen.
  function liveFloor(s, now, rand) {
    const t2 = C.newOrder(s, { type: "dine_in", tableId: "T2", at: now - 34 * 60000 });
    C.addLine(s, t2.id, { itemId: "i_paneer_tikka" });
    C.addLine(s, t2.id, { itemId: "i_butter_chicken", variantId: "v_bc_f" });
    C.addLine(s, t2.id, { itemId: "i_butter_naan", qty: 4 });
    C.sendKot(s, t2.id, now - 32 * 60000);
    C.addLine(s, t2.id, { itemId: "i_mango_lassi", qty: 2 });

    const t5 = C.newOrder(s, { type: "dine_in", tableId: "T5", at: now - 12 * 60000 });
    C.addLine(s, t5.id, { itemId: "i_chicken_biryani", addonIds: ["a_raita"] });
    C.addLine(s, t5.id, { itemId: "i_masala_chai", qty: 2 });
    C.sendKot(s, t5.id, now - 11 * 60000);

    const ta = C.newOrder(s, { type: "takeaway", at: now - 6 * 60000, customer: { name: "Walk-in", note: "Sample" } });
    C.addLine(s, ta.id, { itemId: "i_veg_biryani" });
    C.addLine(s, ta.id, { itemId: "i_gulab_jamun" });

    const z = C.intakePartnerOrder(s, C.samplePartnerPayload(s, "zomato", rand), now - 9 * 60000);
    C.acceptPartner(s, z.id, 15, now - 8 * 60000);
    C.intakePartnerOrder(s, C.samplePartnerPayload(s, "swiggy", rand), now - 50000);

    // Leave two stock problems for the demo: mango pulp has run out (so mango
    // lassi switches itself off) and paneer is under its reorder level.
    C.byId(s.rawMaterials, "rm_mango").stock = 0.05;
    C.byId(s.rawMaterials, "rm_paneer").stock = 1.2;
  }

  return { seed, baseState };
});

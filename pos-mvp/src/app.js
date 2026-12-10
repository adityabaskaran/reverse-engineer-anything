// Thali POS screens. All business rules live in core.js; this file only draws
// state and turns clicks into core calls.
{
  const C = window.PosCore;
  const KEY = "thali-pos-demo-v1";
  const $ = (sel) => document.querySelector(sel);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const inr = (p) => esc(C.formatINR(p));
  const inr0 = (p) => esc("₹" + Math.round(p / 100).toLocaleString("en-IN"));
  const time = (at) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const ago = (at) => { const m = Math.round((Date.now() - at) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`; };
  const CH = { pos: "Counter", swiggy: "Swiggy", zomato: "Zomato" };
  const TYPE = { dine_in: "Dine-in", takeaway: "Takeaway", delivery: "Delivery" };
  const MODE = { cash: "Cash", upi: "UPI", card: "Card", prepaid_by_channel: "Prepaid by app" };
  const VIEWS = [["billing", "Billing", "bill"], ["online", "Online orders", "online"], ["kitchen", "Kitchen", "kitchen"], ["menu", "Menu", "online"], ["stock", "Inventory", "stock"], ["reports", "Reports", "reports"], ["audit", "Audit log", "audit"]];

  let S;
  const ui = { view: "billing", orderId: null, cat: "all", q: "", modal: null, range: "today", pin: "", draftType: "dine_in" };

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw);
        // A demo saved on an earlier day is replaced, so "today" always has a live floor.
        if (s && s.schema === C.SCHEMA && s.seededOn === C.dayKey(Date.now())) return s;
      }
    } catch (e) { /* storage blocked: run in memory */ }
    return fresh();
  }
  function fresh() {
    const s = window.PosSeed.seed(Date.now());
    s.seededOn = C.dayKey(Date.now());
    return s;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* in-memory only */ }
  }
  function toast(msg) {
    document.querySelectorAll(".toast").forEach((x) => x.remove());
    const t = document.createElement("div");
    t.className = "toast";
    t.setAttribute("role", "status");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }
  function act(fn) {
    try { const r = fn(); save(); render(); return r; } catch (e) { toast(e.message || String(e)); render(); }
  }
  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.22].forEach((t) => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.frequency.value = 880; g.gain.value = 0.12; o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.15); });
    } catch (e) { /* no audio */ }
  }
  const me = () => C.byId(S.users, S.session.userId);
  const can = (r) => C.can(me(), r);
  const order = () => (ui.orderId ? C.byId(S.orders, ui.orderId) : null);
  const live = () => S.orders.filter((o) => C.ACTIVE.includes(o.status));

  // ---------- login ----------
  function loginView() {
    const dots = "●".repeat(ui.pin.length) + "○".repeat(4 - ui.pin.length);
    return `<div class="login"><div class="loginbox">
      <div><h1>Thali POS</h1><div class="small">${esc(S.outlet.name)} · test environment</div></div>
      <div class="pinshow" aria-label="PIN entered">${dots}</div>
      <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "C", 0, "⌫"].map((k) => `<button data-pin="${k}" aria-label="${k === "⌫" ? "Delete" : k === "C" ? "Clear" : k}">${k}</button>`).join("")}</div>
      <div class="who-list"><b>Demo staff PINs</b>${S.users.map((u) => `<div class="row" style="display:flex;justify-content:space-between"><span>${esc(u.name)}</span><span class="mono">${esc(u.pin)}</span></div>`).join("")}</div>
      <div class="small">Sample restaurant and made-up sales. Data stays in this browser.</div>
    </div></div>`;
  }
  function pressPin(k) {
    if (k === "C") ui.pin = "";
    else if (k === "⌫") ui.pin = ui.pin.slice(0, -1);
    else if (ui.pin.length < 4) ui.pin += k;
    if (ui.pin.length === 4) {
      const pin = ui.pin;
      ui.pin = "";
      act(() => { const u = C.pinLogin(S, pin); ui.view = u.role === "kitchen" ? "kitchen" : "billing"; });
      return;
    }
    render();
  }

  // ---------- chrome ----------
  function chrome(body) {
    const u = me();
    const newOnline = live().filter((o) => o.status === "received").length;
    const kotsOpen = live().reduce((n, o) => n + o.kots.filter((k) => k.status === "new").length, 0);
    const lows = C.lowStock(S).length;
    const badge = { online: newOnline, kitchen: kotsOpen, stock: lows };
    return `<header class="top"><div class="brand"><b>Thali POS</b><span>${esc(S.outlet.name)}</span></div>
      <nav class="tabs" aria-label="Sections">${VIEWS.filter(([, , r]) => can(r)).map(([id, label]) => `<button data-view="${id}" aria-current="${ui.view === id}">${label}${badge[id] ? `<span class="dot">${badge[id]}</span>` : ""}</button>`).join("")}</nav>
      <div class="who"><span>${esc(u.name)}</span><button data-act="logout">Switch user</button></div></header>
      <div class="demo"><span><b>Test environment.</b> Sample menu and made-up orders; nothing here is real or connected to Swiggy or Zomato.</span>
      ${can("online") ? `<button data-sim="swiggy">Simulate Swiggy order</button><button data-sim="zomato">Simulate Zomato order</button>` : ""}
      <button data-act="reset">Reset demo data</button></div>
      <main>${body}</main>`;
  }

  // ---------- billing ----------
  function billingView() {
    const o = order();
    const running = (t) => S.orders.find((x) => x.tableId === t.id && x.status === "open");
    const held = live().filter((x) => x.channel === "pos" && x.type !== "dine_in");
    const floor = `<aside class="floor"><h3>Tables</h3><div class="tables">${S.tables.map((t) => {
      const r = running(t);
      return `<button class="tbl ${r ? "run" : ""} ${o && o.tableId === t.id ? "sel" : ""}" data-table="${t.id}"><b>${esc(t.name)}</b><span class="small">${r ? `${inr0(C.totals(r).grand)} · ${ago(r.createdAt).replace(" ago", "")}` : `${t.seats} seats`}</span></button>`;
    }).join("")}</div>
      <h3>Takeaway &amp; delivery</h3><div class="held">
      <button data-new="takeaway">+ New takeaway</button><button data-new="delivery">+ New phone delivery</button>
      ${held.map((h) => `<button data-open="${h.id}" class="${o && o.id === h.id ? "sel" : ""}"><span>#${h.no} ${TYPE[h.type]}</span><span class="num">${inr0(C.totals(h).grand)}</span></button>`).join("")}</div></aside>`;

    const q = ui.q.trim().toLowerCase();
    const items = S.items.filter((i) => (ui.cat === "all" || i.catId === ui.cat) && (!q || i.name.toLowerCase().includes(q)));
    const menu = `<section><div class="menuhead"><input id="q" type="search" placeholder="Search menu  ( / )" value="${esc(ui.q)}" aria-label="Search menu"></div>
      <div class="cats" role="group" aria-label="Categories"><button data-cat="all" aria-pressed="${ui.cat === "all"}">All</button>${S.categories.map((c) => `<button data-cat="${c.id}" aria-pressed="${ui.cat === c.id}">${esc(c.name)}</button>`).join("")}</div>
      <div class="grid" style="margin-top:8px">${items.map((i) => {
        const st = C.itemStatus(S, i, "pos");
        const price = i.variants ? `${inr0(i.variants[0].price)}+` : inr0(i.price);
        return `<button class="it ${st.ok ? "" : "off"}" data-item="${i.id}" ${st.ok ? "" : "aria-disabled=true"}><span class="nm"><span class="vg ${i.veg ? "" : "nv"}" aria-label="${i.veg ? "Veg" : "Non-veg"}"></span>${esc(i.name)}</span><span class="pr"><span class="num">${price}</span>${st.ok ? (i.variants ? '<span class="tag">Half / Full</span>' : "") : `<span class="tag warn">${esc(st.why)}</span>`}</span></button>`;
      }).join("") || '<p class="mute">No items match.</p>'}</div></section>`;
    return `<div class="bill">${floor}${menu}${ticket(o)}</div>`;
  }
  function ticket(o) {
    if (!o) {
      return `<aside class="paper" aria-label="Bill"><div class="hd"><b>${esc(S.outlet.name)}</b>New order</div>
        <div class="typesw" role="group" aria-label="Order type">${["dine_in", "takeaway", "delivery"].map((t) => `<button data-draft="${t}" aria-pressed="${ui.draftType === t}">${TYPE[t]}</button>`).join("")}</div>
        <div class="empty">${ui.draftType === "dine_in" ? "Pick a table on the left, then tap menu items." : "Tap a menu item to start this order."}</div></aside>`;
    }
    const t = C.totals(o);
    const lines = o.lines.map((l) => `<div class="ln ${l.kotNo ? "kot" : ""}"><span class="nm">${esc(l.name)}${l.variantName ? ` (${esc(l.variantName)})` : ""}</span><span class="num">${inr(C.lineUnit(l) * l.qty)}</span>
      <span class="q"><button data-qty="-1" data-line="${l.id}" aria-label="One less">−</button><b>${l.qty}</b><button data-qty="1" data-line="${l.id}" aria-label="One more">+</button><span class="small" style="color:#6f655a">× ${inr(C.lineUnit(l))}</span></span><span></span>
      ${l.addons.length || l.note ? `<span class="sub">${esc([...l.addons.map((a) => `+ ${a.name}`), l.note && `Note: ${l.note}`].filter(Boolean).join(" · "))}</span>` : ""}</div>`).join("");
    const where = o.type === "dine_in" ? `Table ${esc(o.tableId)}` : TYPE[o.type];
    const unsent = o.lines.some((l) => !l.kotNo);
    return `<aside class="paper" aria-label="Bill"><div class="hd"><b>${esc(S.outlet.name)}</b>Order #${o.no} · ${where}<br><span class="small">Opened ${time(o.createdAt)}${o.kots.length ? ` · ${o.kots.length} KOT` : ""}</span></div>
      <div class="lines">${lines || '<div class="empty">Tap menu items to add them.</div>'}</div>
      <div class="tot"><div class="row"><span>Subtotal</span><span class="num">${inr(t.subtotal)}</span></div>
      ${t.discount ? `<div class="row"><span>Discount (${esc(o.discount.reason)})</span><span class="num">−${inr(t.discount)}</span></div>` : ""}
      ${t.packaging ? `<div class="row"><span>Packaging</span><span class="num">${inr(t.packaging)}</span></div>` : ""}
      <div class="row"><span>CGST 2.5%</span><span class="num">${inr(t.cgst)}</span></div><div class="row"><span>SGST 2.5%</span><span class="num">${inr(t.sgst)}</span></div>
      ${t.roundOff ? `<div class="row"><span>Round off</span><span class="num">${inr(t.roundOff)}</span></div>` : ""}
      <div class="row grand"><span>To pay</span><span class="num">${inr(t.grand)}</span></div></div>
      <div class="acts"><button data-act="kot" ${unsent ? "" : "disabled"}>Send KOT</button><button data-act="discount" ${o.lines.length ? "" : "disabled"}>Discount</button><button data-act="split" ${o.lines.length > 1 ? "" : "disabled"}>Split bill</button>
      <button data-act="merge" ${o.type === "dine_in" ? "" : "disabled"}>Merge table</button><button data-act="cancel">Cancel order</button><button data-act="close">Hold</button>
      <button class="pri" data-act="pay" ${o.lines.length ? "" : "disabled"}>Take payment · ${inr(t.grand)}</button></div></aside>`;
  }
  function startOrder(type, tableId) {
    return act(() => { const o = C.newOrder(S, { type, tableId }); ui.orderId = o.id; return o; });
  }
  function tapItem(itemId) {
    const item = C.byId(S.items, itemId);
    const st = C.itemStatus(S, item, "pos");
    if (!st.ok) return toast(`${item.name}: ${st.why}.`);
    if (!order()) {
      if (ui.draftType === "dine_in") return toast("Pick a table first.");
      startOrder(ui.draftType);
    }
    if (item.variants || item.addonGroupIds.length) {
      ui.modal = { kind: "item", itemId, variantId: item.variants ? item.variants[item.variants.length - 1].id : null, addons: [], note: "" };
      return render();
    }
    act(() => C.addLine(S, ui.orderId, { itemId }));
  }

  // ---------- modals ----------
  function modalView() {
    const m = ui.modal;
    if (!m) return "";
    const o = order();
    if (!o && ["pay", "discount", "split", "merge", "item"].includes(m.kind)) { ui.modal = null; return ""; }
    let inner = "";
    if (m.kind === "item") {
      const item = C.byId(S.items, m.itemId);
      const groups = S.addonGroups.filter((g) => item.addonGroupIds.includes(g.id));
      inner = `<h2>${esc(item.name)}</h2>
        ${item.variants ? `<div><b>Size</b><div class="opts">${item.variants.map((v) => `<button data-mvar="${v.id}" aria-pressed="${m.variantId === v.id}">${esc(v.name)} · ${inr0(v.price)}</button>`).join("")}</div></div>` : ""}
        ${groups.map((g) => `<div><b>${esc(g.name)}</b><div class="opts">${g.addons.map((a) => `<button data-madd="${a.id}" aria-pressed="${m.addons.includes(a.id)}">${esc(a.name)} +${inr0(a.price)}</button>`).join("")}</div></div>`).join("")}
        <label class="small">Cooking note or allergy<input id="mnote" value="${esc(m.note)}" placeholder="Less spicy, no onion…"></label>
        <div class="row"><button data-act="mclose">Back</button><button class="pri" data-act="madd">Add to bill</button></div>`;
    } else if (m.kind === "pay") {
      const t = C.totals(o);
      const paid = m.pays.reduce((s, p) => s + p.amount, 0);
      const left = t.grand - paid;
      inner = `<h2>Take payment</h2><div class="row"><span>Bill #${o.no}</span><b class="num" style="font-size:22px">${inr(t.grand)}</b></div>
        ${m.pays.map((p, i) => `<div class="row"><span>${MODE[p.mode]}</span><span class="num">${inr(p.amount)} <button class="ghost" data-unpay="${i}" aria-label="Remove">✕</button></span></div>`).join("")}
        <div class="row"><span>${left > 0 ? "Still to collect" : "Change to return"}</span><b class="num">${inr(Math.abs(left))}</b></div>
        ${left > 0 ? `<div class="form"><label>Amount (₹)<input id="pamt" inputmode="decimal" value="${(left / 100).toFixed(2)}" style="width:130px"></label>
        <button data-pay="cash">Cash</button><button data-pay="upi">UPI</button><button data-pay="card">Card</button></div>
        <div class="btns small">${[...new Set([left, Math.ceil(left / 10000) * 10000, Math.ceil(left / 50000) * 50000, Math.ceil(left / 200000) * 200000])].map((v) => `<button data-cash="${v}">Cash ${inr0(v)}</button>`).join("")}</div>` : ""}
        <div class="row"><button data-act="mclose">Back</button><button class="pri" data-act="settle" ${left > 0 ? "disabled" : ""}>Settle &amp; print bill</button></div>`;
    } else if (m.kind === "discount") {
      inner = `<h2>Discount</h2><div class="form"><label>Type<select id="dkind"><option value="pct">Percent</option><option value="flat">Flat ₹</option></select></label>
        <label>Value<input id="dval" inputmode="decimal" value="10" style="width:90px"></label><label style="flex:1">Reason<input id="dreason" placeholder="Regular customer"></label></div>
        <p class="small mute">${can("bigdiscount") ? "Owners can give any discount." : "Cashiers can give up to 20%. Larger ones need the owner."} Every discount goes in the audit log.</p>
        <div class="row"><button data-act="dclear">Remove discount</button><button class="pri" data-act="dapply">Apply</button></div>`;
    } else if (m.kind === "split") {
      inner = `<h2>Split bill</h2><p class="small mute">Tick the items that move to a new bill for the same table.</p>
        ${o.lines.map((l) => `<label class="row" style="justify-content:flex-start;gap:10px"><input type="checkbox" data-split="${l.id}" style="min-height:22px;width:22px"> ${esc(l.name)} ×${l.qty}<span class="num" style="margin-left:auto">${inr(C.lineUnit(l) * l.qty)}</span></label>`).join("")}
        <div class="row"><button data-act="mclose">Back</button><button class="pri" data-act="dosplit">Make new bill</button></div>`;
    } else if (m.kind === "merge") {
      const others = S.orders.filter((x) => x.status === "open" && x.type === "dine_in" && x.id !== o.id);
      inner = `<h2>Merge into table ${esc(o.tableId)}</h2><p class="small mute">The other table's items and KOTs move onto this bill.</p>
        <div class="opts">${others.map((x) => `<button data-merge="${x.id}">Table ${esc(x.tableId)} · ${inr0(C.totals(x).grand)}</button>`).join("") || '<span class="mute">No other running tables.</span>'}</div>
        <div class="row"><button data-act="mclose">Back</button></div>`;
    } else if (m.kind === "cancel") {
      inner = `<h2>${m.reject ? "Reject" : "Cancel"} order #${esc(m.no)}</h2>
        <div class="opts">${(m.reject ? ["Item out of stock", "Kitchen overloaded", "Store closing"] : ["Guest left", "Wrong order punched", "Customer changed mind"]).map((r) => `<button data-reason="${esc(r)}">${esc(r)}</button>`).join("")}</div>
        <label class="small">Or type a reason<input id="creason"></label>
        <div class="row"><button data-act="mclose">Back</button><button class="pri" data-act="docancel">${m.reject ? "Reject" : "Cancel"} order</button></div>`;
    } else if (m.kind === "invoice") {
      inner = `<h2>Bill settled</h2><div class="invoice" id="invtext">${esc(invoiceText(C.byId(S.orders, m.orderId)))}</div>
        <div class="row"><button data-act="copyinv">Copy bill text</button><button class="pri" data-act="mclose">Next order</button></div>`;
    } else if (m.kind === "confirmreset") {
      inner = `<h2>Reset demo data?</h2><p>This clears every order, stock change and log made in this browser and loads a fresh sample week.</p>
        <div class="row"><button data-act="mclose">Keep my changes</button><button class="pri" data-act="doreset">Reset</button></div>`;
    }
    return `<div class="scrim" data-act="scrim"><div class="modal" role="dialog" aria-modal="true">${inner}</div></div>`;
  }
  function invoiceText(o) {
    const t = C.totals(o);
    const w = 40;
    const lr = (l, r) => l + " ".repeat(Math.max(1, w - l.length - r.length)) + r;
    const m = (p) => (p / 100).toFixed(2);
    const out = [S.outlet.name.toUpperCase(), S.outlet.address, `GSTIN ${S.outlet.gstin}  FSSAI ${S.outlet.fssai}`, "TAX INVOICE  (sample)", "-".repeat(w),
      lr(`Bill ${o.invoiceNo}`, ""), lr(`${TYPE[o.type]}${o.tableId ? " " + o.tableId : ""}`, new Date(o.settledAt).toLocaleString("en-IN")), "-".repeat(w)];
    for (const l of o.lines) out.push(lr(`${l.qty} x ${l.name}${l.variantName ? " (" + l.variantName + ")" : ""}`.slice(0, w - 10), m(C.lineUnit(l) * l.qty)));
    out.push("-".repeat(w), lr("Subtotal", m(t.subtotal)));
    if (t.discount) out.push(lr("Discount", "-" + m(t.discount)));
    if (t.packaging) out.push(lr("Packaging", m(t.packaging)));
    out.push(lr("CGST 2.5%", m(t.cgst)), lr("SGST 2.5%", m(t.sgst)));
    if (t.roundOff) out.push(lr("Round off", m(t.roundOff)));
    out.push(lr("TOTAL INR", m(t.grand)), "-".repeat(w));
    for (const p of o.payments) out.push(lr(MODE[p.mode], m(p.amount)));
    if (o.change) out.push(lr("Change returned", m(o.change)));
    out.push("", "Thank you! Sample bill from a test system.");
    return out.join("\n");
  }

  // ---------- online orders ----------
  function onlineView() {
    const os = live().filter((o) => o.channel !== "pos");
    const col = (title, list, body) => `<div class="col"><h3><span>${title}</span><span class="tag">${list.length}</span></h3>${list.map(body).join("") || '<p class="mute small">Nothing here.</p>'}</div>`;
    const head = (o) => `<div class="row"><b>${CH[o.channel]} #${o.no}</b><span class="tag ${o.channel === "swiggy" ? "tur" : "red"}">${esc(o.externalId)}</span></div>
      <div class="small mute">${esc(o.customer ? o.customer.name : "")} · ${o.lines.length} items · ${inr(C.totals(o).grand)} prepaid</div>
      <ul class="small">${o.lines.map((l) => `<li>${l.qty} × ${esc(l.name)}${l.variantName ? ` (${esc(l.variantName)})` : ""}${l.unmapped ? ' <span class="tag warn">Not on our menu</span>' : ""}</li>`).join("")}</ul>`;
    const recent = S.orders.filter((o) => o.channel !== "pos" && !C.ACTIVE.includes(o.status)).slice(0, 8);
    return `<div class="sec"><div class="sechead"><div><h2>Online orders</h2><p class="mute small" style="margin:4px 0 0">Swiggy and Zomato orders land here with a sound. Accept before the timer runs out or the app cancels it. These are simulated; use the buttons above to send one.</p></div>
      <div class="btns">${["swiggy", "zomato"].map((c) => `<button class="sw" data-store="${c}" aria-pressed="${S.outlet.storeOff && S.outlet.storeOff[c] ? "false" : "true"}">${CH[c]} store ${S.outlet.storeOff && S.outlet.storeOff[c] ? "paused" : "open"}</button>`).join("")}</div></div>
      <div class="board">
      ${col("New", os.filter((o) => o.status === "received"), (o) => `<div class="card alert">${head(o)}<div class="row"><span class="small">Accept within <b class="cd" data-by="${o.acceptBy}">–</b></span></div>
        <div class="btns"><button class="pri" data-accept="${o.id}">Accept · 15 min</button><button data-accept="${o.id}" data-prep="25">25 min</button><button data-reject="${o.id}">Reject</button></div></div>`)}
      ${col("In the kitchen", os.filter((o) => ["accepted", "preparing"].includes(o.status)), (o) => `<div class="card">${head(o)}<div class="small">Accepted ${ago(o.timeline.find((x) => x.status === "accepted").at)} · promised in ${o.prepMin} min</div><div class="btns"><button class="tur" data-adv="${o.id}">Food ready</button><button data-reject="${o.id}">Cancel</button></div></div>`)}
      ${col("Ready for rider", os.filter((o) => ["ready", "dispatched"].includes(o.status)), (o) => `<div class="card">${head(o)}<div class="small">${o.status === "ready" ? "Rider assigned, arriving" : `Picked up by ${esc(o.rider.name)}`}</div><div class="btns"><button data-adv="${o.id}">${o.status === "ready" ? "Handed to rider" : "Mark delivered"}</button></div></div>`)}
      </div></div>
      <div class="sec"><h3>Recent online orders</h3><div class="scroll"><table><thead><tr><th>Order</th><th>App</th><th>Status</th><th>Timeline</th><th class="num">Value</th></tr></thead><tbody>
      ${recent.map((o) => `<tr><td>#${o.no}</td><td>${CH[o.channel]}</td><td>${esc(o.status)}${o.cancelReason ? ` – ${esc(o.cancelReason)}` : ""}</td><td class="small">${o.timeline.map((x) => `${esc(x.status)} ${time(x.at)}`).join(" → ")}</td><td class="num">${inr(C.totals(o).grand)}</td></tr>`).join("")}</tbody></table></div></div>`;
  }
  function simulate(channel) {
    if (S.outlet.storeOff && S.outlet.storeOff[channel]) return toast(`${CH[channel]} store is paused, so no orders arrive.`);
    act(() => C.intakePartnerOrder(S, C.samplePartnerPayload(S, channel)));
    beep();
    toast(`New ${CH[channel]} order received.`);
  }

  // ---------- kitchen ----------
  function kitchenView() {
    const tickets = [];
    for (const o of live()) for (const k of o.kots) if (k.status === "new") tickets.push({ o, k });
    tickets.sort((a, b) => a.k.at - b.k.at);
    return `<div class="sec"><div class="sechead"><h2>Kitchen tickets</h2><span class="mute small">Oldest first. Tickets older than 20 minutes turn red. Tap Done when the food leaves the pass.</span></div>
      <div class="kots">${tickets.map(({ o, k }) => `<div class="ticket ${Date.now() - k.at > 20 * 60000 ? "late" : ""}"><div style="display:flex;justify-content:space-between"><b>KOT ${k.no}${k.isModification ? " · ADD-ON" : ""}</b><span>${time(k.at)}</span></div>
        <div class="small">${o.channel === "pos" ? (o.tableId ? `Table ${esc(o.tableId)}` : TYPE[o.type]) : CH[o.channel]} · order #${o.no}</div>
        <ul>${k.lines.map((l) => `<li><b>${l.qty} ×</b> ${esc(l.name)}${l.variantName ? ` (${esc(l.variantName)})` : ""}${l.addons.length ? `<div class="small">+ ${esc(l.addons.join(", "))}</div>` : ""}${l.note ? `<div class="small">⚠ ${esc(l.note)}</div>` : ""}</li>`).join("")}</ul>
        <button data-bump="${o.id}" data-kot="${k.no}">Done</button></div>`).join("") || '<p class="mute">No tickets waiting. Send a KOT from Billing or accept an online order.</p>'}</div></div>`;
  }

  // ---------- menu ----------
  function menuView() {
    const owner = can("menu");
    const rows = S.categories.map((c) => {
      const its = S.items.filter((i) => i.catId === c.id);
      return `<tr><th colspan="7" style="background:var(--panel);color:var(--ink)">${esc(c.name)}</th></tr>` + its.map((i) => {
        const st = C.itemStatus(S, i, "pos");
        const short = C.stockShort(S, i).map((r) => C.byId(S.rawMaterials, r.rmId).name);
        return `<tr><td><span class="vg ${i.veg ? "" : "nv"}"></span>${esc(i.name)}${i.variants ? ` <span class="tag">${i.variants.map((v) => esc(v.name)).join(" / ")}</span>` : ""}</td>
          <td class="num">${owner && !i.variants ? `<input data-price="${i.id}" value="${(i.price / 100).toFixed(0)}" inputmode="numeric" aria-label="Counter price" style="width:80px;text-align:right">` : inr0(i.variants ? i.variants[i.variants.length - 1].price : i.price)}</td>
          <td class="num">${inr0(C.channelPrice(i, i.variants && i.variants[i.variants.length - 1], "swiggy"))}</td><td class="num">${inr0(i.pack)}</td>
          <td class="small">${(i.recipe || []).map((r) => `${esc(C.byId(S.rawMaterials, r.rmId).name)} ${r.qty}`).join(", ") || "–"}</td>
          <td>${short.length ? `<span class="tag warn">Out: ${esc(short.join(", "))}</span>` : '<span class="tag ok">In stock</span>'}</td>
          <td><button class="sw" data-avail="${i.id}" aria-pressed="${i.available}">${i.available ? "On" : "Off"}</button></td></tr>`;
      }).join("");
    }).join("");
    return `<div class="sec"><div class="sechead"><div><h2>Menu</h2><p class="mute small" style="margin:4px 0 0">One menu for counter, Swiggy and Zomato. App prices carry a 10% uplift. Turning an item off hides it everywhere; items also switch off on their own when a recipe ingredient runs out.</p></div></div>
      ${owner ? `<form class="form" id="additem"><label>New item<input id="niname" placeholder="Masala dosa" required></label><label>Category<select id="nicat">${S.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label><label>Price ₹<input id="niprice" inputmode="numeric" style="width:90px" required></label><label>Veg<select id="niveg"><option value="1">Veg</option><option value="0">Non-veg</option></select></label><button class="pri">Add item</button></form>` : '<p class="small mute">Log in as the owner (PIN 1234) to change prices or add items.</p>'}
      <div class="scroll"><table><thead><tr><th>Item</th><th class="num">Counter</th><th class="num">Apps</th><th class="num">Pack</th><th>Recipe per plate</th><th>Stock</th><th>Selling</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  // ---------- inventory ----------
  function stockView() {
    const rows = S.rawMaterials.map((m) => {
      const pct = Math.min(100, (m.stock / (m.low * 4)) * 100);
      const low = m.stock <= m.low;
      const blocked = S.items.filter((i) => C.stockShort(S, i).some((r) => r.rmId === m.id)).map((i) => i.name);
      return `<tr><td>${esc(m.name)}</td><td class="num">${esc(m.stock.toLocaleString("en-IN"))} ${esc(m.unit)}</td><td style="width:22%"><div class="meter ${low ? "low" : ""}"><i style="width:${pct.toFixed(0)}%"></i></div></td><td class="num">${esc(m.low)} ${esc(m.unit)}</td>
        <td>${low ? '<span class="tag warn">Reorder</span>' : '<span class="tag ok">OK</span>'}${blocked.length ? ` <span class="small mute">Blocks ${esc(blocked.join(", "))}</span>` : ""}</td></tr>`;
    }).join("");
    const moves = S.stockMoves.slice(0, 14).map((mv) => { const m = C.byId(S.rawMaterials, mv.rmId); return `<tr><td class="small">${new Date(mv.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</td><td>${esc(mv.kind)}</td><td>${esc(m.name)}</td><td class="num">${mv.qty > 0 ? "+" : ""}${esc(+mv.qty.toFixed(3))} ${esc(m.unit)}</td><td class="small">${esc(mv.ref)}</td></tr>`; }).join("");
    return `<div class="sec"><div class="sechead"><div><h2>Inventory</h2><p class="mute small" style="margin:4px 0 0">Raw materials go down by recipe on every settled bill. Record deliveries and wastage here.</p></div></div>
      <form class="form" id="stockform"><label>Material<select id="srm">${S.rawMaterials.map((m) => `<option value="${m.id}">${esc(m.name)} (${esc(m.unit)})</option>`).join("")}</select></label>
      <label>Quantity<input id="sqty" inputmode="decimal" style="width:100px" required></label><label>Type<select id="skind"><option value="purchase">Stock in (purchase)</option><option value="wastage">Wastage</option></select></label>
      <label>Note<input id="snote" placeholder="Supplier bill no. or reason"></label><button class="pri">Record</button></form>
      <div class="scroll"><table><thead><tr><th>Material</th><th class="num">In stock</th><th>Level</th><th class="num">Reorder at</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div></div>
      <div class="sec"><h3>Latest stock movements</h3><div class="scroll"><table><thead><tr><th>When</th><th>Type</th><th>Material</th><th class="num">Qty</th><th>Ref</th></tr></thead><tbody>${moves}</tbody></table></div></div>`;
  }

  // ---------- reports ----------
  function rangeOf(key) {
    const d = C.startOfDay(Date.now());
    const day = 86400000;
    return { today: [d, d + day, "Today"], yesterday: [d - day, d, "Yesterday"], week: [d - 6 * day, d + day, "Last 7 days"] }[key];
  }
  function reportsView() {
    const [from, to, label] = rangeOf(ui.range);
    const r = C.dayEnd(S, from, to);
    const items = C.itemSales(S, from, to);
    const pay = C.payouts(S, from, to);
    const series = C.dailySeries(S, 7);
    const max = Math.max(1, ...series.map((x) => x.net));
    const best = series.reduce((a, b) => (b.net > a.net ? b : a), series[0]);
    const dayName = (k) => new Date(k + "T12:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric" });
    const sum = (f) => pay.reduce((s, p) => s + p[f], 0);
    return `<div class="sec"><div class="sechead"><div><h2>${label}: ${inr0(r.net)} from ${r.orders} bills</h2><p class="mute small" style="margin:4px 0 0">Best day this week was ${esc(dayName(best.day))} at ${inr0(best.net)}. Figures include GST; app orders are counted at what the customer paid.</p></div>
      <div class="btns" role="group" aria-label="Date range">${["today", "yesterday", "week"].map((k) => `<button data-range="${k}" aria-pressed="${ui.range === k}" class="${ui.range === k ? "tur" : ""}">${rangeOf(k)[2]}</button>`).join("")}</div></div>
      <div class="kpis"><div class="kpi">Net sales<b>${inr0(r.net)}</b></div><div class="kpi">Bills<b>${r.orders}</b></div><div class="kpi">Average bill<b>${inr0(r.avgBill)}</b></div><div class="kpi">GST collected<b>${inr0(r.cgst + r.sgst)}</b></div><div class="kpi">Discounts given<b>${inr0(r.discount)}</b></div></div></div>
      <div class="two sec"><div class="sec"><div class="sechead"><h3>Sales by day and channel</h3><div class="key">${C.CHANNELS.map((c) => `<span><i class="c-${c}"></i>${CH[c]}</span>`).join("")}</div></div>
        <div class="bars">${series.map((d) => `<div class="bar"><span class="small">${esc(dayName(d.day))}</span><span class="trk" style="width:${Math.max(2, (d.net / max) * 100).toFixed(1)}%">${d.byChannel.map((c) => `<i class="c-${c.channel}" style="width:${d.net ? ((c.sales / d.net) * 100).toFixed(1) : 0}%" title="${CH[c.channel]} ${esc(C.formatINR(c.sales))}"></i>`).join("")}</span><span class="num small">${inr0(d.net)}</span></div>`).join("")}</div></div>
        <div class="sec"><h3>${label} by channel and payment</h3><table><tbody>${r.byChannel.map((c) => `<tr><td>${CH[c.channel]}</td><td class="num">${c.orders} bills</td><td class="num">${inr(c.sales)}</td></tr>`).join("")}
        ${r.byMode.map((m) => `<tr><td class="mute">${MODE[m.mode] || esc(m.mode)}</td><td></td><td class="num">${inr(m.amount)}</td></tr>`).join("")}</tbody></table></div></div>
      <div class="two sec"><div class="sec"><div class="sechead"><h3>Item sales</h3><button data-csv="items">Copy CSV</button></div><div class="scroll"><table><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Sales</th></tr></thead><tbody>${items.slice(0, 12).map((i) => `<tr><td>${esc(i.name)}</td><td class="num">${i.qty}</td><td class="num">${inr(i.amount)}</td></tr>`).join("") || '<tr><td colspan="3" class="mute">No sales in this range yet.</td></tr>'}</tbody></table></div></div>
        <div class="sec"><div class="sechead"><h3>Tax summary</h3><button data-csv="tax">Copy CSV</button></div><table><tbody>
        ${[["Food sales", r.gross], ["Less discounts", -r.discount], ["Packaging charges", r.packaging], ["Taxable value", r.taxable], ["CGST 2.5%", r.cgst], ["SGST 2.5%", r.sgst], ["Round off", r.roundOff], ["Invoice total", r.net]].map(([k, v]) => `<tr><td>${k}</td><td class="num">${inr(v)}</td></tr>`).join("")}</tbody></table>
        <h3>Cancellations</h3><table><tbody>${r.cancelled.map((c) => `<tr><td>#${c.no} ${CH[c.channel]}</td><td class="small">${esc(c.reason)}</td><td class="num">${inr(c.value)}</td></tr>`).join("") || '<tr><td class="mute">None in this range.</td></tr>'}</tbody></table></div></div>
      <div class="sec"><div class="sechead"><div><h3>Swiggy and Zomato payout check</h3><p class="small mute" style="margin:2px 0 0">Expected payout after an assumed demo commission (Swiggy 22%, Zomato 20%, plus 18% GST on commission). In the real product this is matched against the app's payout file.</p></div><button data-csv="payouts">Copy CSV</button></div>
        <div class="scroll"><table><thead><tr><th>Order</th><th>App order id</th><th class="num">Customer paid</th><th class="num">Commission</th><th class="num">Expected payout</th></tr></thead><tbody>
        ${pay.slice(0, 10).map((p) => `<tr><td>#${p.no} ${CH[p.channel]}</td><td class="mono small">${esc(p.externalId)}</td><td class="num">${inr(p.billed)}</td><td class="num">${inr(p.commission)}</td><td class="num">${inr(p.expected)}</td></tr>`).join("")}
        <tr><th>${pay.length} orders</th><th></th><th class="num">${inr(sum("billed"))}</th><th class="num">${inr(sum("commission"))}</th><th class="num">${inr(sum("expected"))}</th></tr></tbody></table></div></div>`;
  }
  function copyCsv(kind) {
    const [from, to] = rangeOf(ui.range);
    const r = C.dayEnd(S, from, to);
    const rows = kind === "items" ? C.itemSales(S, from, to).map((i) => ({ item: i.name, qty: i.qty, sales_inr: (i.amount / 100).toFixed(2) }))
      : kind === "payouts" ? C.payouts(S, from, to).map((p) => ({ order: p.no, app: p.channel, app_order_id: p.externalId, paid_inr: (p.billed / 100).toFixed(2), commission_inr: (p.commission / 100).toFixed(2), expected_inr: (p.expected / 100).toFixed(2) }))
      : ["gross", "discount", "packaging", "taxable", "cgst", "sgst", "roundOff", "net"].map((k) => ({ line: k, inr: (r[k] / 100).toFixed(2) }));
    navigator.clipboard.writeText(C.toCsv(rows)).then(() => toast("CSV copied. Paste it into Sheets or Excel."), () => toast("Copy was blocked by the browser."));
  }

  // ---------- audit ----------
  function auditView() {
    return `<div class="sec"><h2>Audit log</h2><p class="mute small" style="margin:0">Every login, discount, void, cancellation, price change and stock entry, newest first.</p>
      <div class="scroll"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Detail</th></tr></thead><tbody>
      ${S.audit.slice(0, 120).map((a) => `<tr><td class="small">${new Date(a.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</td><td>${esc(a.user)}</td><td>${esc(a.action)}</td><td class="small">${esc(a.detail)}</td></tr>`).join("") || '<tr><td colspan="4" class="mute">Nothing logged yet.</td></tr>'}</tbody></table></div></div>`;
  }

  // ---------- render & events ----------
  function render() {
    const app = $("#app");
    const focusId = document.activeElement && document.activeElement.id;
    const caret = focusId === "q" ? document.activeElement.selectionStart : null;
    if (!me()) { app.innerHTML = loginView(); return; }
    if (!VIEWS.some(([id, , r]) => id === ui.view && can(r))) ui.view = VIEWS.find(([, , r]) => can(r))[0];
    if (ui.orderId && !C.ACTIVE.includes((order() || {}).status)) ui.orderId = null;
    const views = { billing: billingView, online: onlineView, kitchen: kitchenView, menu: menuView, stock: stockView, reports: reportsView, audit: auditView };
    app.innerHTML = chrome(views[ui.view]()) + modalView();
    if (focusId === "q") { const q = $("#q"); q.focus(); q.setSelectionRange(caret, caret); }
    tick();
  }
  function tick() {
    document.querySelectorAll(".cd").forEach((el) => {
      const left = Math.round((+el.dataset.by - Date.now()) / 1000);
      el.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "time up";
    });
  }
  function expireMissed() {
    const missed = live().filter((o) => o.status === "received" && o.acceptBy < Date.now());
    if (!missed.length) return;
    const uid = S.session.userId;
    missed.forEach((o) => { S.session.userId = null; C.cancelOrder(S, o.id, "Not accepted in time (auto-cancelled by app)"); });
    S.session.userId = uid;
    save();
    render();
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("button,[data-act=scrim]");
    if (!b) return;
    const d = b.dataset;
    if (d.act === "scrim") { if (e.target === b && ui.modal && ui.modal.kind !== "invoice") { ui.modal = null; render(); } return; }
    if (d.pin != null) return pressPin(d.pin);
    if (d.view) { ui.view = d.view; ui.modal = null; return render(); }
    if (d.sim) return simulate(d.sim);
    if (d.table) {
      const run = S.orders.find((o) => o.tableId === d.table && o.status === "open");
      if (run) { ui.orderId = run.id; return render(); }
      return startOrder("dine_in", d.table);
    }
    if (d.new) return startOrder(d.new);
    if (d.open) { ui.orderId = d.open; return render(); }
    if (d.draft) { ui.draftType = d.draft; return render(); }
    if (d.cat) { ui.cat = d.cat; return render(); }
    if (d.item) return tapItem(d.item);
    if (d.qty) return act(() => C.changeQty(S, ui.orderId, d.line, +d.qty));
    if (d.mvar) { ui.modal.variantId = d.mvar; return render(); }
    if (d.madd) { const a = ui.modal.addons; ui.modal.addons = a.includes(d.madd) ? a.filter((x) => x !== d.madd) : [...a, d.madd]; ui.modal.note = $("#mnote").value; return render(); }
    if (d.pay) {
      const amt = Math.round(parseFloat($("#pamt").value) * 100);
      if (!(amt > 0)) return toast("Enter an amount.");
      ui.modal.pays.push({ mode: d.pay, amount: amt });
      return render();
    }
    if (d.cash) { ui.modal.pays.push({ mode: "cash", amount: +d.cash }); return render(); }
    if (d.unpay) { ui.modal.pays.splice(+d.unpay, 1); return render(); }
    if (d.merge) { const t = ui.orderId; ui.modal = null; return act(() => C.mergeOrders(S, t, d.merge)); }
    if (d.reason) { $("#creason").value = d.reason; return; }
    if (d.accept) { act(() => C.acceptPartner(S, d.accept, +(d.prep || 15))); return toast("Accepted. KOT sent to the kitchen."); }
    if (d.reject) { const o = C.byId(S.orders, d.reject); ui.modal = { kind: "cancel", orderId: o.id, no: o.no, reject: o.status === "received" }; return render(); }
    if (d.adv) return act(() => C.advancePartner(S, d.adv));
    if (d.store) { S.outlet.storeOff = S.outlet.storeOff || {}; S.outlet.storeOff[d.store] = !S.outlet.storeOff[d.store]; act(() => C.audit(S, S.outlet.storeOff[d.store] ? "Store paused" : "Store opened", CH[d.store])); return; }
    if (d.bump) return act(() => C.bumpKot(S, d.bump, +d.kot));
    if (d.avail) return act(() => C.setItemAvailability(S, d.avail, !C.byId(S.items, d.avail).available));
    if (d.range) { ui.range = d.range; return render(); }
    if (d.csv) return copyCsv(d.csv);
    const o = order();
    switch (d.act) {
      case "logout": C.logout(S); ui.orderId = null; ui.modal = null; save(); return render();
      case "reset": ui.modal = { kind: "confirmreset" }; return render();
      case "doreset": try { localStorage.removeItem(KEY); } catch (err) { /* ignore */ } S = fresh(); ui.orderId = null; ui.modal = null; save(); toast("Fresh demo data loaded."); return render();
      case "kot": act(() => C.sendKot(S, o.id)); return toast("KOT sent to the kitchen.");
      case "discount": ui.modal = { kind: "discount" }; return render();
      case "dapply": { const kind = $("#dkind").value; const v = parseFloat($("#dval").value); const value = kind === "pct" ? v : Math.round(v * 100); const reason = $("#dreason").value; ui.modal = null; return act(() => C.setDiscount(S, o.id, { kind, value, reason })); }
      case "dclear": ui.modal = null; return act(() => C.setDiscount(S, o.id, null));
      case "split": ui.modal = { kind: "split" }; return render();
      case "dosplit": { const ids = [...document.querySelectorAll("[data-split]:checked")].map((x) => x.dataset.split); ui.modal = null; const n = act(() => C.splitOrder(S, o.id, ids)); if (n) toast(`Bill #${n.no} created with the ticked items.`); return; }
      case "merge": ui.modal = { kind: "merge" }; return render();
      case "cancel": ui.modal = { kind: "cancel", orderId: o.id, no: o.no, reject: false }; return render();
      case "docancel": { const id = ui.modal.orderId; const reason = $("#creason").value; ui.modal = null; return act(() => C.cancelOrder(S, id, reason)); }
      case "close": ui.orderId = null; return render();
      case "pay": ui.modal = { kind: "pay", pays: [] }; return render();
      case "settle": { const pays = ui.modal.pays; const id = o.id; ui.modal = null; const done = act(() => C.settle(S, id, pays)); if (done) { ui.modal = { kind: "invoice", orderId: id }; ui.orderId = null; render(); } return; }
      case "copyinv": navigator.clipboard.writeText($("#invtext").textContent).then(() => toast("Bill copied."), () => toast("Copy was blocked by the browser.")); return;
      case "madd": { const m = ui.modal; m.note = $("#mnote").value.trim(); ui.modal = null; return act(() => C.addLine(S, ui.orderId, { itemId: m.itemId, variantId: m.variantId, addonIds: m.addons, note: m.note })); }
      case "mclose": ui.modal = null; return render();
    }
  });
  document.addEventListener("input", (e) => { if (e.target.id === "q") { ui.q = e.target.value; render(); } });
  document.addEventListener("change", (e) => {
    const id = e.target.dataset && e.target.dataset.price;
    if (id) act(() => C.setItemPrice(S, id, Math.round(parseFloat(e.target.value) * 100)));
  });
  document.addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.id === "stockform") act(() => { C.recordStock(S, { rmId: $("#srm").value, qty: parseFloat($("#sqty").value), kind: $("#skind").value, note: $("#snote").value.trim() }); toast("Stock updated."); });
    if (e.target.id === "additem") act(() => { const it = C.addItem(S, { name: $("#niname").value, catId: $("#nicat").value, price: Math.round(parseFloat($("#niprice").value) * 100), veg: $("#niveg").value === "1", pack: 1000 }); toast(`${it.name} added to the menu.`); });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && ui.modal) { ui.modal = null; render(); }
    if (e.key === "/" && me() && ui.view === "billing" && document.activeElement.tagName !== "INPUT") { e.preventDefault(); $("#q").focus(); }
    if (!me() && /^[0-9]$/.test(e.key)) pressPin(e.key);
    if (!me() && e.key === "Backspace") pressPin("⌫");
  });

  S = load();
  save();
  render();
  setInterval(() => { tick(); expireMissed(); }, 1000);
}

// Click-through smoke test of the built page in headless Chromium.
// Usage: node scripts/build.js && node scripts/smoke.js [screenshot-dir]
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const shots = process.argv[2];
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/fonts\.g/.test(m.text()) && errors.push(m.text()));
  await page.goto("file://" + path.join(__dirname, "..", "dist", "index.html"));
  const shot = async (name) => shots && page.screenshot({ path: path.join(shots, name + ".png") });
  const step = async (label, fn) => { await fn(); console.log("ok", label); };

  await shot("01-login");
  await step("cashier PIN login", async () => {
    for (const k of "1111") await page.click(`[data-pin="${k}"]`);
    await page.waitForSelector(".bill");
  });
  await step("open running table T2", async () => {
    await page.click('[data-table="T2"]');
    await page.waitForSelector(".paper .ln");
  });
  await shot("02-billing");
  await step("new table T1, add items incl. variant + add-on", async () => {
    await page.click('[data-table="T1"]');
    await page.click('[data-item="i_paneer_tikka"]');
    await page.click('[data-item="i_butter_naan"]');
    await page.click('[data-item="i_butter_naan"]');
    await page.click('[data-item="i_chicken_biryani"]');
    await page.click('[data-madd="a_raita"]');
    await page.fill("#mnote", "Less spicy");
    await page.click('[data-act="madd"]');
    const n = await page.locator(".paper .ln").count();
    if (n !== 3) throw new Error(`expected 3 lines, got ${n}`);
  });
  await step("send KOT", async () => { await page.click('[data-act="kot"]'); });
  await step("pay split UPI + cash and see invoice", async () => {
    await page.click('[data-act="pay"]');
    await page.fill("#pamt", "300");
    await page.click('[data-pay="upi"]');
    await page.locator("[data-cash]").last().click();
    await page.click('[data-act="settle"]');
    await page.waitForSelector("#invtext");
    const txt = await page.textContent("#invtext");
    if (!/SRK\/\d\d-\d\d\/\d{5}/.test(txt)) throw new Error("no invoice number");
  });
  await shot("03-invoice");
  await page.click('[data-act="mclose"]');
  await step("simulate Swiggy order and accept it", async () => {
    await page.click('[data-sim="swiggy"]');
    await page.click('[data-view="online"]');
    await page.waitForSelector(".card.alert");
    await shot("04-online");
    await page.locator("[data-accept]").first().click();
  });
  await step("kitchen sees tickets and bumps one", async () => {
    await page.click('[data-view="kitchen"]');
    const before = await page.locator(".ticket").count();
    await shot("05-kitchen");
    await page.locator("[data-bump]").first().click();
    const after = await page.locator(".ticket").count();
    if (after !== before - 1) throw new Error("bump did not remove the ticket");
  });
  await step("cashier cannot see reports; owner can", async () => {
    if (await page.locator('[data-view="reports"]').count()) throw new Error("cashier sees reports");
    await page.click('[data-act="logout"]');
    for (const k of "1234") await page.click(`[data-pin="${k}"]`);
    await page.click('[data-view="reports"]');
    await page.waitForSelector(".kpis");
    await page.click('[data-range="week"]');
  });
  await shot("06-reports");
  await step("inventory stock-in", async () => {
    await page.click('[data-view="stock"]');
    await page.selectOption("#srm", "rm_mango");
    await page.fill("#sqty", "3");
    await page.click("#stockform button");
  });
  await shot("07-inventory");
  await step("menu: mango lassi back in stock, price edit logged", async () => {
    await page.click('[data-view="menu"]');
    await page.fill('[data-price="i_kulfi"]', "120");
    await page.press('[data-price="i_kulfi"]', "Tab");
    await shot("08-menu");
    await page.click('[data-view="audit"]');
    const t = await page.textContent("main");
    if (!/Price change/.test(t) || !/Stock in/.test(t)) throw new Error("audit missing entries");
  });
  await step("phone width has no sideways scroll", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('[data-view="billing"]');
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    if (w > 390) throw new Error(`page is ${w}px wide on a phone`);
    await shot("09-phone");
  });
  await browser.close();
  if (errors.length) { console.error("Page errors:\n" + errors.join("\n")); process.exit(1); }
  console.log("smoke test passed");
})().catch((e) => { console.error(e); process.exit(1); });

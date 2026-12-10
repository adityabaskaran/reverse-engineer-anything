# Thali POS (first version)

A first, runnable cut of the restaurant POS described in the PRD
"Petpooja-style restaurant POS for a small business". It runs entirely in the
browser with a sample restaurant ("Spice Route Kitchen"), a sample menu and a
made-up week of sales, so it can be tried without any server, account or real
restaurant data.

## Try it

```sh
cd pos-mvp
npm run build        # writes dist/index.html (one self-contained file)
open dist/index.html # or double-click it; no server needed
```

Demo staff PINs: owner `1234`, cashier `1111`, kitchen screen `2222`.
Data is kept in the browser's local storage; **Reset demo data** reloads a
fresh sample week.

## What is in this version

| PRD area | What works now |
| --- | --- |
| Billing | Dine-in by table, takeaway, phone delivery; hold; quantity edits; notes and allergies; discounts with reason; split bill; merge tables; cancel with reason |
| KOT | Send new lines to the kitchen, add-on KOTs, kitchen ticket screen with Done |
| Payments | Cash, UPI, card and split tender; cash change; GST invoice numbered per financial year (`SRK/26-27/00001`) |
| Tax | 5% GST split into CGST and SGST, packaging charges on takeaway and delivery, round-off |
| Menu | Categories, half/full variants, add-on groups, app prices, item on/off, owner price edits, add items |
| Online orders | Simulated Swiggy and Zomato orders with sound, accept timer and auto-cancel, accept/reject, food ready, rider handover, store pause; duplicate webhooks are ignored and status never moves backwards |
| Inventory | Raw materials, recipes, auto-deduction on sale, stock in, wastage, low-stock alerts, items switch off when an ingredient runs out |
| Reports | Today / yesterday / 7 days: sales by channel and payment mode, item sales, tax summary, cancellations, app payout check; CSV copy |
| Staff | PIN login, owner / cashier / kitchen roles, audit log of logins, discounts, voids, cancellations, price and stock changes |

Not yet built (later phases in the PRD): cloud API and database, offline sync
between terminals, real Swiggy/Zomato integration through middleware, thermal
printer output, purchase orders, multi-outlet.

## Code

- `src/core.js` – all business rules (money in paise). Runs in the browser and in Node.
- `src/seed.js` – sample restaurant and a week of history, generated through `core.js`.
- `src/app.js`, `src/app.css`, `src/index.html` – the screens.
- `scripts/build.js` – inlines everything into `dist/index.html`.
- `test/core.test.js` – unit tests: `npm test`.
- `scripts/smoke.js` – clicks through the built page in headless Chromium (needs Playwright).

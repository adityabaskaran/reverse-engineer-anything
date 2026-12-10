// Inlines the app into one self-contained HTML file: dist/index.html.
const fs = require("node:fs");
const path = require("node:path");

const src = path.join(__dirname, "..", "src");
const read = (f) => fs.readFileSync(path.join(src, f), "utf8");
const html = read("index.html")
  .replace("/*@CSS@*/", () => read("app.css"))
  .replace("/*@CORE@*/", () => read("core.js"))
  .replace("/*@SEED@*/", () => read("seed.js"))
  .replace("/*@APP@*/", () => read("app.js"));
const out = path.join(__dirname, "..", "dist");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "index.html"), html);
console.log(`dist/index.html ${(html.length / 1024).toFixed(0)} KB`);

"use strict";
// Keep the double-click release reproducible. Node is only needed by contributors.
const fs = require("fs");
const path = require("path");
const base = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(base, file),"utf8").replace(/\r\n/g,"\n");
const out = path.join(base, "Hearth.html");
const parts = {
  "/* STYLES */": "src/styles.css",
  "<!-- ICONS -->": "src/icons.svg",
  "<!-- HOUSE -->": "src/house.svg",
  "/* MODEL */": "src/model.js",
  "/* APP */": "src/app.js"
};
let html = read("src/index.html");
for (const [tag,file] of Object.entries(parts)) {
  if (!html.includes(tag)) throw Error("Missing "+tag);
  html = html.replace(tag, () => read(file).trimEnd());
}
html = html.replace("</body>", () => "<!--\n" + read("LUCIDE-LICENSE.txt") + "\n-->\n</body>");
if (process.argv.includes("--check")) {
  if (read("Hearth.html") !== html) throw Error("Run node scripts/build.js to update Hearth.html.");
  console.log("Hearth.html matches the source.");
} else {
  fs.writeFileSync(out,html);
  console.log("Built "+out);
}

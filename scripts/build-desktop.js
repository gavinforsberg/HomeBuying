"use strict";
// Ship only the static UI. The Tauri bundle never contains the source tree,
// database, user files, build credentials, or an HTTP server.
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");
const source = name => fs.readFileSync(path.join(root, "src", name), "utf8");
const dest = path.join(root,"dist");
fs.mkdirSync(dest,{recursive:true});
const html = source("index.html")
  .replace(/ *<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, "")
  .replace('<html lang="en">', '<html lang="en" data-runtime="desktop">')
  .replace("<style>/* STYLES */</style>", '<link rel="stylesheet" href="styles.css">')
  .replace("<!-- ICONS -->", () => source("icons.svg"))
  .replace("<!-- HOUSE -->", () => source("house.svg"))
  .replace("<script>/* MODEL */</script>", '<script src="model.js"></script>\n  <script src="desktop.js"></script>')
  .replace("<script>/* APP */</script>", '<script src="app.js"></script>');
if (!html.includes('src="desktop.js"') || html.includes("/* APP */")) throw Error("Check desktop script tags");
fs.writeFileSync(path.join(dest, "index.html"), html);
for (const file of ["app.js","desktop.js","model.js","styles.css"])
  fs.writeFileSync(path.join(dest,file),source(file));
fs.copyFileSync(path.join(root,"LUCIDE-LICENSE.txt"),path.join(dest,"LUCIDE-LICENSE.txt"));
console.log("Prepared desktop assets in dist/");

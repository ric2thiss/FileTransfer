const fs = require("fs");
const dir = process.argv.includes("--hosted") ? "hosted/" : "build/";
fs.mkdirSync(dir, { recursive: true });
const assets = {};
function asset(url, path, type) {
  let data = fs.readFileSync(path);
  assets[url] = [type, data.toString("base64")];
}
for (const [file, type] of Object.entries({
  "index.html": "text/html; charset=utf-8",
  "style.css": "text/css",
  "app.js": "application/javascript",
  "drive.js": "application/javascript",
  "upload.js": "application/javascript",
  "privacy.html": "text/html; charset=utf-8",
  "qr.js": "application/javascript",
  "files.svg": "image/svg+xml",
}))
  asset(file === "index.html" ? "/" : "/" + file, "public/" + file, type);
asset(
  "/font",
  "node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2",
  "font/woff2",
);
for (const icon of [
  "x",
  "clock-3",
  "circle-question-mark",
  "upload",
  "download",
  "file",
  "copy",
  "arrow-right",
])
  asset(
    "/icons/" + icon + ".svg",
    "node_modules/lucide-static/icons/" + icon + ".svg",
    "image/svg+xml",
  );
require("esbuild").buildSync({
  entryPoints: ["src/worker.mjs"],
  bundle: true,
  format: "esm",
  outfile: dir + "index.js",
  banner: { js: "const assets=" + JSON.stringify(assets) + ";" },
});
if (dir === "build/") process.exit(0);
fs.writeFileSync(dir + ".gitignore", "dist/\n");
const config = dir + ".openai/hosting.json";
fs.writeFileSync(
  config,
  JSON.stringify({ ...JSON.parse(fs.readFileSync(config)), r2: "BUCKET" }),
);
fs.writeFileSync(
  dir + "build.cjs",
  `const fs=require('fs')
fs.mkdirSync('dist/server',{recursive:true})
fs.mkdirSync('dist/.openai',{recursive:true})
fs.copyFileSync('index.js','dist/server/index.js')
fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json')`,
);

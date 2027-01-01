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
if (process.argv.includes("--web")) {
  const origin =
    process.env.RELAY_API_ORIGIN ||
    "https://relay-transfer-api.ric2thiss.workers.dev";
  const parsed = new URL(origin);
  if (
    parsed.origin !== origin ||
    (parsed.protocol !== "https:" && parsed.hostname !== "127.0.0.1")
  )
    throw Error("Invalid API origin");
  fs.mkdirSync("dist/icons", { recursive: true });
  fs.writeFileSync(
    "dist/download-worker.js",
    "const RELAY_API=" +
      JSON.stringify(origin) +
      ";\n" +
      fs.readFileSync("public/download-worker.js", "utf8"),
  );
  for (const [path, [type, encoded]] of Object.entries(assets)) {
    let data = Buffer.from(encoded, "base64");
    if (path === "/upload.js")
      data = Buffer.concat([
        Buffer.from(
          "window.RELAY_API_ORIGIN=" + JSON.stringify(origin) + ";\n",
        ),
        data,
      ]);
    if (path === "/privacy.html")
      data = Buffer.from(
        data
          .toString()
          .replace(
            /Physical deletion runs[\s\S]*?longer\./,
            "Cloudflare schedules deletion at expiry. Cleanup can take longer.",
          ),
      );
    fs.writeFileSync("dist" + (path === "/" ? "/index.html" : path), data);
  }
  process.exit(0);
}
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

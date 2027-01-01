require("esbuild").buildSync({
  entryPoints: ["qrcode"],
  bundle: true,
  globalName: "QR",
  minify: true,
  outfile: "public/qr.js",
});

const { Miniflare } = require("miniflare");
const server = new Miniflare(
  require("miniflare").convertV4MiniflareOptions({
    modules: true,
    scriptPath: "build/index.js",
    compatibilityDate: "2025-06-01",
    r2Buckets: ["BUCKET"],
    r2Persist: "./storage/relay-v2",
    host: "127.0.0.1",
    port: Number(process.env.PORT || 3000),
  }),
);
server.ready.then((url) => console.log(url.href));

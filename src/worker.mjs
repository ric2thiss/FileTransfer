import { upload } from "./application/upload.mjs";
const fail = (error, status = 400) => Response.json({ error }, { status });
async function clean(bucket) {
  const { objects } = await bucket.list({ prefix: "expiry/", limit: 25 });
  for (const { key } of objects) {
    const [, time, code] = key.split("/");
    if (+time > Date.now()) break;
    await bucket.delete(["data/" + code, "info/" + code, key]);
  }
}
async function handle(req, bucket, ctx) {
  const url = new URL(req.url),
    path = url.pathname;
  if (req.method === "GET" && assets[path]) {
    const [type, data] = assets[path];
    return new Response(
      Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
      { headers: { "Content-Type": type } },
    );
  }
  if (path === "/api/uploads") ctx.waitUntil(clean(bucket));
  if (path.startsWith("/api/uploads")) return upload(req, bucket, path);
  const match = path.match(/^\/api\/files\/([A-Z2-9]{8})(?:\/(\d+))?$/);
  if (match && req.method === "GET") {
    const [, code, index] = match;
    const info = await bucket.get("info/" + code);
    if (!info) return fail("Transfer unavailable. Check the code.", 404);
    const { files, expires } = await info.json();
    if (expires <= Date.now()) {
      ctx.waitUntil(clean(bucket));
      return fail("This transfer has expired.", 410);
    }
    if (index === undefined) return Response.json({ files, expires });
    const f = files[index];
    if (!f) return fail("File unavailable.", 404);
    const range = req.headers.get("Range");
    let start = 0,
      end = f.size - 1;
    if (range) {
      const parts = range.match(/^bytes=(\d+)-(\d*)$/);
      if (!parts) return fail("Unsupported range.", 416);
      start = Number(parts[1]);
      end = parts[2] ? Math.min(end, Number(parts[2])) : end;
      if (start > end) return fail("Invalid range.", 416);
    }
    const object = f.size
      ? await bucket.get("data/" + code, {
          range: { offset: f.offset + start, length: end - start + 1 },
        })
      : null;
    if (f.size && !object) return fail("File unavailable.", 404);
    const type =
      url.searchParams.has("preview") &&
      f.name.match(/\.(png|jpe?g|webp|gif)$/i);
    const headers = type
      ? {
          "Content-Type":
            "image/" + type[1].toLowerCase().replace(/^jpg$/, "jpeg"),
        }
      : {
          "Content-Type": "application/octet-stream",
          "Content-Disposition":
            "attachment; filename*=UTF-8''" +
            encodeURIComponent(f.name).replace(/'/g, "%27"),
        };
    headers["Accept-Ranges"] = "bytes";
    if (range)
      headers["Content-Range"] = "bytes " + start + "-" + end + "/" + f.size;
    return new Response(object?.body || null, {
      headers,
      status: range ? 206 : 200,
    });
  }
  return fail("Not found", 404);
}
export default {
  async fetch(req, env, ctx) {
    let res;
    try {
      res = await handle(req, env.BUCKET, ctx);
    } catch {
      res = fail("Storage unavailable. Please try again.", 503);
    }
    res.headers.set("X-Content-Type-Options", "nosniff");
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    res.headers.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' https://accounts.google.com; style-src 'self' https://accounts.google.com; connect-src 'self' https://accounts.google.com https://www.googleapis.com; frame-src https://accounts.google.com; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    return res;
  },
};

import { manifest, PART } from "./domain/transfer.mjs";
import { SEGMENT } from "./infrastructure/free-store.mjs";
export { RelayStore } from "./infrastructure/free-store.mjs";
const fail = (error, status = 400) => Response.json({ error }, { status });
const segment = (env, token, index) => env.RELAY.getByName(token + "-" + index);
async function handle(req, env) {
  const url = new URL(req.url),
    path = url.pathname;
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  const catalog = env.RELAY.getByName("catalog");
  if (req.method === "POST") {
    const token = req.headers.get("X-Relay"),
      size = Number(req.headers.get("Content-Length"));
    if (!token) return fail("Invalid request.", 403);
    if (path === "/api/uploads") {
      const plan =
        size > 0 &&
        size <= 64000 &&
        manifest(await req.json().catch(() => null));
      if (!plan) return fail("Choose up to 20 files totaling 1 GB or less.");
      const reservation = await catalog.reserve(plan);
      return reservation
        ? Response.json(reservation)
        : fail("Storage is full. Try again later.", 503);
    }
    const match = path.match(
      /^\/api\/uploads\/([A-Z2-9]{8})\/(complete|[1-9]\d{0,2})$/,
    );
    if (!match) return fail("Unknown upload.");
    const [, code, action] = match;
    const entry = await catalog.lookup(code);
    if (!entry || entry.token !== token)
      return fail("Upload unavailable.", 403);
    const count = Math.ceil(entry.bytes / PART);
    if (action === "complete") {
      if (entry.ready) return Response.json({ code });
      const parts =
        size > 0 && size <= 64000 && (await req.json().catch(() => null));
      if (!Array.isArray(parts) || parts.length !== count)
        return fail("Incomplete transfer.");
      const receipts = [];
      for (let i = 0; i < Math.ceil(entry.bytes / SEGMENT); i++)
        receipts.push(...(await segment(env, token, i).receipts()));
      if (
        receipts.length !== count ||
        receipts.some(
          ({ n, tag }, i) =>
            n !== i + 1 || parts[i]?.partNumber !== n || parts[i]?.etag !== tag,
        )
      )
        return fail("Missing upload parts.");
      return (await catalog.publish(code, token))
        ? Response.json({ code })
        : fail("Transfer expired.", 410);
    }
    const n = Number(action),
      offset = (n - 1) * PART;
    if (
      entry.ready ||
      n > count ||
      size !== Math.min(PART, entry.bytes - offset)
    )
      return fail("Invalid part.");
    return segment(env, token, Math.floor(offset / SEGMENT)).fetch(
      "https://internal/?n=" +
        n +
        "&length=" +
        size +
        "&expires=" +
        entry.expires,
      { method: "POST", body: req.body },
    );
  }
  const match = path.match(/^\/api\/files\/([A-Z2-9]{8})(?:\/(\d+))?$/);
  if (!match || req.method !== "GET") return fail("Not found.", 404);
  const [, code, index] = match;
  const entry = await catalog.lookup(code);
  if (!entry?.ready) return fail("Transfer unavailable. Check the code.", 404);
  const files = JSON.parse(entry.files);
  if (index === undefined)
    return Response.json({ files, expires: entry.expires });
  const file = files[index];
  if (!file) return fail("File unavailable.", 404);
  const range = req.headers.get("Range");
  let start = 0,
    end = file.size - 1;
  if (range) {
    const parts = range.match(/^bytes=(\d+)-(\d*)$/);
    if (!parts) return fail("Invalid range.", 416);
    start = Number(parts[1]);
    if (parts[2]) end = Math.min(end, Number(parts[2]));
    if (start > end) return fail("Invalid range.", 416);
  }
  const type =
    url.searchParams.has("preview") &&
    file.name.match(/\.(png|jpe?g|webp|gif)$/i);
  const headers = type
    ? {
        "Content-Type":
          "image/" + type[1].toLowerCase().replace(/^jpg$/, "jpeg"),
      }
    : {
        "Content-Type": "application/octet-stream",
        "Content-Disposition":
          "attachment; filename*=UTF-8''" +
          encodeURIComponent(file.name).replace(/'/g, "%27"),
      };
  headers["Accept-Ranges"] = "bytes";
  if (range)
    headers["Content-Range"] = "bytes " + start + "-" + end + "/" + file.size;
  const length = end - start + 1;
  let body = null;
  if (length) {
    const stream = new FixedLengthStream(length);
    body = stream.readable;
    // Use the runtime's native stream pipeline and signal a truncated response to clients.
    pipeSegments(
      env,
      entry.token,
      file.offset + start,
      length,
      stream.writable,
    ).catch(async () => {
      try {
        await stream.writable.abort();
      } catch {}
    });
  }
  return new Response(body, { status: range ? 206 : 200, headers });
}
async function pipeSegments(env, token, pos, remaining, destination) {
  while (remaining) {
    const offset = pos % SEGMENT;
    const length = Math.min(remaining, SEGMENT - offset);
    const source = await segment(env, token, Math.floor(pos / SEGMENT)).fetch(
      "https://internal/?offset=" + offset + "&length=" + length,
    );
    if (!source.ok) throw Error("Segment unavailable");
    await source.body.pipeTo(destination, { preventClose: remaining > length });
    pos += length;
    remaining -= length;
  }
}
export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin");
    const allowed = (env.WEB_ORIGIN || "")
      .split(",")
      .map(value => value.trim().replace(/\/$/, ""));
    if (origin && !allowed.includes(origin))
      return fail("Origin not allowed.", 403);
    let response;
    try {
      response = await handle(req, env);
    } catch (error) {
      console.error(error.message);
      response = fail("Storage temporarily unavailable.", 503);
    }
    const res = new Response(response.body, response);
    const h = res.headers;
    h.append("Vary", "Origin");
    if (origin) h.set("Access-Control-Allow-Origin", origin);
    h.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    h.set("Access-Control-Allow-Headers", "X-Relay, Content-Type, Range");
    h.set(
      "Access-Control-Expose-Headers",
      "Content-Range, Content-Disposition",
    );
    h.set("Access-Control-Max-Age", "600");
    h.set("Cache-Control", "no-store");
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Content-Security-Policy", "default-src 'none'; sandbox");
    return res;
  },
};

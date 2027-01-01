// Only handle explicit download URLs. Never cache user files or credentials.
self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const match = url.pathname.match(/^\/download\/([A-Z2-9]{8})\/(\d{1,2})$/);
  if (
    url.origin !== self.location.origin ||
    event.request.method !== "GET" ||
    !match
  )
    return;
  const target = RELAY_API + "/api/files/" + match[1] + "/" + match[2];
  event.respondWith(
    download(target, event.request).catch(() => Response.redirect(target, 302)),
  );
});

const STEP = 8 * 1024 * 1024;
async function readPart(url, start, end, signal) {
  for (let n = 0; ; n++) {
    try {
      const res = await fetch(url, {
        headers: { Range: "bytes=" + start + "-" + end },
        signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
      });
      if (res.status !== 206) throw Error("Range unavailable");
      const range = res.headers.get("Content-Range");
      const actual = range?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
      if (
        !actual ||
        Number(actual[1]) !== start ||
        Number(actual[2]) !== Math.min(end, Number(actual[3]) - 1)
      )
        throw Error("Invalid range");
      const data = new Uint8Array(await res.arrayBuffer());
      if (data.length !== Number(actual[2]) - start + 1)
        throw Error("Incomplete response");
      return {
        data,
        total: Number(actual[3]),
        disposition: res.headers.get("Content-Disposition"),
      };
    } catch (error) {
      if (n >= 3 || signal.aborted) throw error;
      await new Promise((r) => setTimeout(r, 500 * 2 ** n));
    }
  }
}
async function download(url, request) {
  const range = request.headers.get("Range");
  const match = range?.match(/^bytes=(\d+)-(\d*)$/);
  if (range && !match) return Response.redirect(url, 302);
  const first = Number(match?.[1] || 0);
  const last = match?.[2] ? Number(match[2]) : Infinity;
  const abort = new AbortController();
  let part = await readPart(
    url,
    first,
    Math.min(last, first + STEP - 1),
    abort.signal,
  );
  const { total, disposition } = part;
  const end = Math.min(total - 1, last);
  const headers = {
    "Content-Type": "application/octet-stream",
    "Content-Length": String(end - first + 1),
    "Content-Disposition": disposition || "attachment",
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (range)
    headers["Content-Range"] = "bytes " + first + "-" + end + "/" + total;
  // Keep a bounded read-ahead window. Emit in order even if requests finish out of order.
  let pos = first,
    next = first + part.data.length;
  const queue = [Promise.resolve(part)];
  function fill() {
    while (queue.length < 3 && next <= end) {
      const stop = Math.min(end, next + STEP - 1);
      queue.push(
        readPart(url, next, stop, abort.signal).catch((error) => ({ error })),
      );
      next = stop + 1;
    }
  }
  fill();
  const stream = new ReadableStream({
    async pull(controller) {
      part = await queue.shift();
      if (part.error || part.total !== total) {
        abort.abort();
        throw part.error || Error("Transfer changed");
      }
      controller.enqueue(part.data);
      pos += part.data.length;
      part = null;
      if (pos > end) controller.close();
      else fill();
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, { headers, status: range ? 206 : 200 });
}

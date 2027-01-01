import { manifest, PART } from "../domain/transfer.mjs";
import { reserve, session } from "../infrastructure/reservations.mjs";
const fail = (error, status = 400) => Response.json({ error }, { status });
async function readJson(req) {
  if (
    !Number(req.headers.get("Content-Length")) ||
    Number(req.headers.get("Content-Length")) > 64000
  )
    return null;
  return req.json().catch(() => null);
}
export async function upload(req, bucket, path) {
  if (
    req.method !== "POST" ||
    req.headers.get("sec-fetch-site") === "cross-site" ||
    !req.headers.has("X-Relay")
  )
    return fail("Invalid request.", 403);
  if (path === "/api/uploads") {
    const plan = manifest(await readJson(req));
    if (!plan) return fail("Choose up to 20 files totaling 1 GB or less.");
    const reservation = await reserve(bucket, plan.total);
    if (!reservation)
      return fail("Temporary storage is full or busy. Please try later.", 503);
    const { code, token, expires } = reservation;
    const upload = plan.total
      ? await bucket.createMultipartUpload("data/" + code)
      : null;
    try {
      await bucket.put("pending/" + code, JSON.stringify({ ...plan, expires }));
      if (
        !(await session(bucket, code, token, { id: upload?.uploadId || null }))
      )
        throw Error();
    } catch (err) {
      await upload?.abort();
      throw err;
    }
    return Response.json({ code, token, expires, partSize: PART });
  }
  const match = path.match(
    /^\/api\/uploads\/([A-Z2-9]{8})\/(complete|[1-9]\d{0,2})$/,
  );
  if (!match) return fail("Unknown upload.");
  const [, code, action] = match,
    token = req.headers.get("X-Relay");
  const entry = await session(bucket, code, token);
  if (!entry) return fail("Upload session unavailable.", 403);
  if (entry.done) return Response.json({ code });
  const count = Math.ceil(entry.total / PART);
  const upload = entry.id
    ? bucket.resumeMultipartUpload("data/" + code, entry.id)
    : null;
  if (action !== "complete") {
    const n = Number(action);
    if (
      !upload ||
      n > count ||
      Number(req.headers.get("Content-Length")) !==
        Math.min(PART, entry.total - (n - 1) * PART)
    )
      return fail("Invalid part size.");
    return Response.json(await upload.uploadPart(n, req.body));
  }
  const parts = await readJson(req);
  if (
    !Array.isArray(parts) ||
    parts.length !== count ||
    parts.some((p, i) => p?.partNumber !== i + 1 || typeof p.etag !== "string")
  )
    return fail("Incomplete upload.");
  const pending = await bucket.get("pending/" + code);
  if (!pending)
    return (await bucket.head("info/" + code))
      ? Response.json({ code })
      : fail("Session expired.");
  if (upload && !(await bucket.head("data/" + code)))
    await upload.complete(parts);
  await bucket.put("info/" + code, await pending.text());
  await session(bucket, code, token, { id: null, done: true });
  await bucket.delete("pending/" + code);
  return Response.json({ code });
}

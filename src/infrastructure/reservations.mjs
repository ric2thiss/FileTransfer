import { DAY, newCode } from "../domain/transfer.mjs";
const LEDGER = "reservations-v2";
// A conditional write serializes reservations across Worker instances.
export async function reserve(bucket, total) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const previous = await bucket.get(LEDGER);
    const entries = previous ? await previous.json() : {};
    const expired = Object.keys(entries)
      .filter((code) => entries[code].expires <= Date.now())
      .slice(0, 4);
    for (const code of expired) {
      const entry = entries[code];
      if (entry.id) {
        try {
          await bucket.resumeMultipartUpload("data/" + code, entry.id).abort();
        } catch (e) {
          if (!/does not exist|NoSuchUpload|10024/i.test(e.message)) throw e;
        }
      }
      await bucket.delete(["data/" + code, "info/" + code, "pending/" + code]);
      delete entries[code];
    }
    const used = Object.values(entries).reduce(
      (sum, item) => sum + item.total,
      0,
    );
    const full = used + total > 8e9 || Object.keys(entries).length >= 500;
    const code = newCode();
    if (entries[code] || (await bucket.head("info/" + code))) continue;
    if (!full)
      entries[code] = {
        total,
        expires: Date.now() + DAY,
        token: crypto.randomUUID(),
      };
    const result = await save(bucket, previous, entries);
    if (result) return full ? null : { code, ...entries[code] };
  }
  return null;
}
function save(bucket, previous, entries) {
  return bucket.put(LEDGER, JSON.stringify(entries), {
    onlyIf: previous
      ? { etagMatches: previous.etag }
      : { etagDoesNotMatch: "*" },
  });
}
export async function session(bucket, code, token, changes) {
  for (let n = 0; n < 6; n++) {
    const previous = await bucket.get(LEDGER);
    if (!previous) return null;
    const entries = await previous.json();
    const entry = entries[code];
    if (!entry || entry.token !== token || entry.expires <= Date.now())
      return null;
    if (!changes) return entry;
    Object.assign(entry, changes);
    if (await save(bucket, previous, entries)) return entry;
  }
  return null;
}

import { DurableObject } from "cloudflare:workers";
import { DAY, PART, newCode } from "../domain/transfer.mjs";
export const SEGMENT = 64 * 1024 * 1024;
const BLOCK = 1024 * 1024;
// One small catalog tracks reservations. Each 64 MiB segment lives in its own object.
export class RelayStore extends DurableObject {
  get sql() {
    return this.ctx.storage.sql;
  }
  async reserve(plan) {
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS transfers(code TEXT PRIMARY KEY, token TEXT, expires INTEGER, bytes INTEGER, files TEXT, ready INTEGER)",
    );
    this.sql.exec("DELETE FROM transfers WHERE expires<=?", Date.now());
    const { used, count } = this.sql
      .exec("SELECT SUM(bytes) used, COUNT(*) count FROM transfers")
      .one();
    if (count >= 500 || used + plan.total > 4000000000) return null;
    const code = newCode(),
      token = crypto.randomUUID(),
      expires = Date.now() + DAY;
    this.sql.exec(
      "INSERT INTO transfers VALUES(?,?,?,?,?,0)",
      code,
      token,
      expires,
      plan.total,
      JSON.stringify(plan.files),
    );
    if (count === 0) await this.ctx.storage.setAlarm(expires);
    return { code, token, expires, partSize: PART };
  }
  lookup(code) {
    if (
      !this.sql
        .exec("SELECT name FROM sqlite_master WHERE name='transfers'")
        .toArray().length
    )
      return null;
    return (
      this.sql
        .exec(
          "SELECT * FROM transfers WHERE code=? AND expires>?",
          code,
          Date.now(),
        )
        .toArray()[0] || null
    );
  }
  publish(code, token) {
    return (
      this.sql.exec(
        "UPDATE transfers SET ready=1 WHERE code=? AND token=? AND expires>?",
        code,
        token,
        Date.now(),
      ).rowsWritten === 1
    );
  }
  async alarm() {
    if (
      this.sql
        .exec("SELECT name FROM sqlite_master WHERE name='transfers'")
        .toArray().length
    ) {
      this.sql.exec("DELETE FROM transfers WHERE expires<=?", Date.now());
      const next = this.sql
        .exec("SELECT MIN(expires) t FROM transfers")
        .one().t;
      if (next) await this.ctx.storage.setAlarm(next);
    } else await this.ctx.storage.deleteAll();
  }
  receipts() {
    if (
      !this.sql
        .exec("SELECT name FROM sqlite_master WHERE name='parts'")
        .toArray().length
    )
      return [];
    return this.sql.exec("SELECT n,tag FROM parts ORDER BY n").toArray();
  }
  async fetch(req) {
    const params = new URL(req.url).searchParams;
    if (req.method === "POST") {
      const n = Number(params.get("n")),
        expires = Number(params.get("expires"));
      const bytes = await req.arrayBuffer();
      if (
        bytes.byteLength !== Number(params.get("length")) ||
        Date.now() >= expires
      )
        return new Response(null, { status: 400 });
      this.sql.exec(
        "CREATE TABLE IF NOT EXISTS parts(n INTEGER PRIMARY KEY,tag TEXT)",
      );
      const previous = this.sql
        .exec("SELECT tag FROM parts WHERE n=?", n)
        .toArray()[0];
      if (previous) return Response.json({ partNumber: n, etag: previous.tag });
      const tag = crypto.randomUUID();
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(
          "CREATE TABLE IF NOT EXISTS blocks(id INTEGER PRIMARY KEY, data BLOB)",
        );
        for (let i = 0; i < bytes.byteLength; i += BLOCK) {
          this.sql.exec(
            "INSERT INTO blocks VALUES(?,?)",
            ((((n - 1) * PART) % SEGMENT) + i) / BLOCK,
            bytes.slice(i, i + BLOCK),
          );
        }
        this.sql.exec("INSERT INTO parts VALUES(?,?)", n, tag);
      });
      await this.ctx.storage.setAlarm(expires);
      return Response.json({ partNumber: n, etag: tag });
    }
    let offset = Number(params.get("offset"));
    const end = offset + Number(params.get("length")),
      sql = this.sql;
    return new Response(
      new ReadableStream({
        pull(controller) {
          const row = sql
            .exec(
              "SELECT data FROM blocks WHERE id=?",
              Math.floor(offset / BLOCK),
            )
            .one();
          const start = offset % BLOCK;
          const bytes = new Uint8Array(
            row.data,
            start,
            Math.min(row.data.byteLength - start, end - offset),
          );
          if (!bytes.length) throw Error("Missing data");
          offset += bytes.length;
          controller.enqueue(bytes);
          if (offset === end) controller.close();
        },
      }),
    );
  }
}

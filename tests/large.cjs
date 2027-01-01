const assert = require("node:assert/strict");
const base = process.env.BASE || "http://127.0.0.1:3000/";
const size = Number(process.env.SIZE || 1e9);
const post = async (path, body, token = "start") => {
  const r = await fetch(base + "api/uploads" + path, {
    method: "POST",
    headers: { "X-Relay": token },
    body,
  });
  const json = await r.json();
  if (!r.ok) throw Error(r.status + " " + json.error);
  return json;
};
(async () => {
  await assert.rejects(
    post("", JSON.stringify([{ name: "over", size: 1e9 + 1 }])),
    /400/,
  );
  async function send() {
    const { code, token, partSize } = await post(
      "",
      JSON.stringify([{ name: "test.bin", size }]),
    );
    await assert.rejects(post("/" + code + "/1", "abc", "wrong"), /403/);
    const parts = [];
    let next = 0,
      sent = 0;
    async function worker() {
      while (next < size) {
        const offset = next;
        next += partSize;
        const n = 1 + offset / partSize;
        const data = Buffer.alloc(Math.min(size - offset, partSize), n);
        for (let attempt = 0; ; attempt++) {
          try {
            parts[n - 1] = await post("/" + code + "/" + n, data, token);
            break;
          } catch (error) {
            if (attempt === 3) throw error;
            await new Promise((resolve) =>
              setTimeout(resolve, 1000 * (attempt + 1)),
            );
          }
        }
        sent += data.length;
        if (Math.floor(sent / 1e8) !== Math.floor((sent - data.length) / 1e8))
          console.log("Uploaded", sent);
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    const complete = () =>
      post("/" + code + "/complete", JSON.stringify(parts), token);
    assert.equal((await complete()).code, code);
    assert.equal((await complete()).code, code);
    console.log("Finalized twice safely");
    if (process.env.RELAY_TEST_RECORD)
      require("node:fs").writeFileSync(
        process.env.RELAY_TEST_RECORD,
        JSON.stringify({ code, partSize, size, base }),
      );
    return { code, partSize, size, base };
  }
  const record = process.env.RELAY_TEST_REUSE
    ? JSON.parse(require("node:fs").readFileSync(process.env.RELAY_TEST_REUSE))
    : await send();
  assert.equal(record.size, size);
  assert.equal(record.base, base);
  const { code, partSize } = record;
  if (process.env.RELAY_TEST_UPLOAD_ONLY) return;
  const url = base + "api/files/" + code + "/0";
  // Drive and resumed downloads can request a range across a storage boundary.
  const boundary = 64 * 1024 * 1024;
  if (size >= boundary + 2) {
    const range = await fetch(url, {
      headers: { Range: "bytes=" + (boundary - 2) + "-" + (boundary + 1) },
    });
    assert.equal(range.status, 206);
    assert.equal(
      range.headers.get("content-range"),
      `bytes ${boundary - 2}-${boundary + 1}/${size}`,
    );
    const before = boundary / partSize;
    assert.deepEqual(
      new Uint8Array(await range.arrayBuffer()),
      Uint8Array.of(before, before, before + 1, before + 1),
    );
    console.log("Verified a range across the segment boundary");
  }
  let bytes = 0;
  for (let attempt = 0; bytes < size; attempt++) {
    const start = bytes;
    try {
      const download = await fetch(url, {
        headers: start ? { Range: "bytes=" + start + "-" } : {},
      });
      assert.equal(download.status, start ? 206 : 200);
      for await (const data of download.body) {
        let i = 0;
        while (i < data.length) {
          const len = Math.min(data.length - i, partSize - (bytes % partSize));
          assert.ok(
            Buffer.from(data.subarray(i, i + len)).equals(
              Buffer.alloc(len, 1 + Math.floor(bytes / partSize)),
            ),
          );
          bytes += len;
          if (Math.floor(bytes / 1e8) !== Math.floor((bytes - len) / 1e8))
            console.log("Verified", bytes);
          i += len;
        }
      }
    } catch (error) {
      if (error.code === "ERR_ASSERTION" || attempt >= 3) throw error;
      console.log("Retrying from byte", bytes);
    }
    if (attempt >= 3) break;
  }
  assert.equal(bytes, size);
  console.log(
    "Verified",
    bytes,
    "bytes in",
    Math.ceil(size / partSize),
    "parts",
  );
})();

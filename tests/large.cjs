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
  const { code, token, partSize } = await post(
    "",
    JSON.stringify([{ name: "test.bin", size }]),
  );
  await assert.rejects(post("/" + code + "/1", "abc", "wrong"), /403/);
  const parts = [];
  for (let offset = 0; offset < size; offset += partSize) {
    const n = parts.length + 1;
    parts.push(
      await post(
        "/" + code + "/" + n,
        Buffer.alloc(Math.min(size - offset, partSize), n),
        token,
      ),
    );
  }
  await post("/" + code + "/complete", JSON.stringify(parts), token);
  const download = await fetch(base + "api/files/" + code + "/0");
  assert.equal(download.status, 200);
  let bytes = 0;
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
      i += len;
    }
  }
  assert.equal(bytes, size);
  console.log("Verified", bytes, "bytes in", parts.length, "parts");
})();

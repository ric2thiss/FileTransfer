import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
test("a short download response is retried before any affected bytes reach disk", async () => {
  const calls = [];
  const context = vm.createContext({
    self: { addEventListener() {} },
    AbortController,
    AbortSignal,
    Response,
    ReadableStream,
    Uint8Array,
    setTimeout: (fn) => fn(),
    fetch: async (_, options) => {
      const range = options.headers.Range;
      calls.push(range);
      const [, start, stop] = range.match(/bytes=(\d+)-(\d+)/).map(Number);
      const end = Math.min(stop, 8 * 1024 * 1024 + 9);
      const missing = calls.length === 2 ? 1 : 0;
      return new Response(
        new Uint8Array(end - start + 1 - missing).fill(start ? 2 : 1),
        {
          status: 206,
          headers: {
            "Content-Range":
              "bytes " + start + "-" + end + "/" + (8 * 1024 * 1024 + 10),
          },
        },
      );
    },
  });
  vm.runInContext(
    fs.readFileSync("public/download-worker.js", "utf8"),
    context,
  );
  const response = await context.download(
    "https://example.invalid/api/files/ABCD1234/0",
    { headers: new Headers() },
  );
  const result = Buffer.from(await response.arrayBuffer());
  assert.equal(result.length, 8 * 1024 * 1024 + 10);
  assert.equal(result[8388607], 1);
  assert.ok(result.subarray(8388608).equals(Buffer.alloc(10, 2)));
  assert.equal(calls.length, 3);
  assert.equal(calls[1], calls[2]);
});

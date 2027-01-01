import { test } from "node:test";
import assert from "node:assert/strict";
import { manifest, LIMIT } from "../src/domain/transfer.mjs";
test("aggregate limit and offsets", () => {
  const file = { name: "test", size: LIMIT - 1 };
  assert.equal(
    manifest([file, { name: "b", size: 1 }]).files[1].offset,
    LIMIT - 1,
  );
  assert.equal(manifest([file, { name: "b", size: 2 }]), null);
  for (const size of [-1, 0.5, Infinity, LIMIT + 1])
    assert.equal(manifest([{ ...file, size }]), null);
  assert.equal(manifest(Array(21).fill({ name: "a", size: 0 })), null);
});

const { chromium } = require("playwright-core");
const fs = require("node:fs");
const assert = require("node:assert/strict");
async function test() {
  const { code, partSize, size } = JSON.parse(
    fs.readFileSync(process.env.RELAY_TEST_REUSE),
  );
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(90000);
    page.on("pageerror", (err) => console.error(err.message));
    await page.goto(process.env.BASE + "?code=" + code);
    const link = page.locator('a.action[href^="/download/"]');
    await link.waitFor();
    const started = page.waitForEvent("download", { timeout: 180000 });
    await link.click({ noWaitAfter: true });
    const item = await started;
    console.log("Download started", item.suggestedFilename());
    const path = await item.path();
    assert.ok(path, await item.failure());
    let pos = 0;
    for await (const bytes of fs.createReadStream(path, {
      highWaterMark: partSize,
    })) {
      assert.ok(
        bytes.equals(
          Buffer.alloc(bytes.length, 1 + Math.floor(pos / partSize)),
        ),
      );
      pos += bytes.length;
    }
    assert.equal(pos, size);
    console.log("Verified browser download:", pos);
  } finally {
    await browser.close();
  }
}
test();

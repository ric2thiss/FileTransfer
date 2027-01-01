const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const base = process.env.BASE || "http://127.0.0.1:3000/";
async function test() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(180000);
    page.on("response", (response) => {
      if (response.url().includes("/api/uploads") && !response.ok())
        console.warn("Upload request failed", response.status());
    });
    const counts = new Map();
    let connected = false;
    await page.route("**/api/uploads**", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const path = new URL(route.request().url()).pathname.split("/").at(-1);
      const count = (counts.get(path) || 0) + 1;
      counts.set(path, count);
      if (path === "2" && !connected) {
        // Wait until the first part has actually been acknowledged, even on slow networks.
        await page.getByText("Uploading 98%", { exact: true }).waitFor();
        return route.abort("internetdisconnected");
      }
      if (path === "complete" && count === 1) {
        const response = await route.fetch({ timeout: 90000 });
        assert.ok(response.ok());
        return route.abort("connectionreset");
      }
      return route.continue();
    });
    await page.goto(base);
    const data = Buffer.alloc(8388608 + 321, 43);
    data[8388608] = 11;
    await page.setInputFiles("#picker", [
      {
        name: "resume.bin",
        mimeType: "application/octet-stream",
        buffer: data,
      },
    ]);
    await page.click(".primary");
    await page
      .getByRole("button", { name: "Resume upload" })
      .or(page.locator("#error:not(:empty)"))
      .first()
      .waitFor();
    assert.equal(
      await page.locator(".primary").innerText(),
      "Resume upload",
      await page.locator("#error").innerText(),
    );
    assert.equal(counts.get("2"), 3);
    connected = true;
    await page.click(".primary");
    await page.waitForSelector(".code");
    assert.equal(counts.get("uploads"), 1);
    assert.equal(counts.get("1"), 1);
    assert.equal(counts.get("2"), 4);
    assert.equal(counts.get("complete"), 2);
    await page.goto(await page.inputValue("input"));
    const download = page.waitForEvent("download");
    await page.locator(".action").click();
    const received = await fs.readFile(await (await download).path());
    assert.ok(received.equals(data));
    console.log(
      "Resumed without re-uploading part one, recovered lost completion and verified bytes.",
    );
  } finally {
    for (const context of browser.contexts())
      for (const page of context.pages())
        await page.unrouteAll({ behavior: "ignoreErrors" });
    await browser.close();
  }
}
test();

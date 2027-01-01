const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const a = await browser.newPage(),
      b = await browser.newPage({ viewport: { width: 375, height: 780 } });
    const base = process.env.BASE || "http://localhost:3000/";
    for (const p of [a, b]) {
      p.setDefaultTimeout(20000);
      p.on("pageerror", console.error);
      await p.goto(base);
    }
    const bytes = Buffer.from([0, 255, 14, 61]);
    await a.setInputFiles("#picker", [
      { name: "café.bin", mimeType: "application/octet-stream", buffer: bytes },
      { name: "test.png", mimeType: "image/png", buffer: await a.screenshot() },
    ]);
    await a.click(".primary");
    const code = (await a.innerText(".code")).trim(),
      link = await a.inputValue("input");
    assert.equal(link, new URL("/?code=" + code, base).href);
    const png = require("pngjs").PNG.sync.read(
      await a.locator("#qr").screenshot(),
    );
    assert.equal(
      require("jsqr")(new Uint8ClampedArray(png.data), png.width, png.height)
        .data,
      link,
    );
    await b.click("#receive");
    await b.fill("input", code);
    await b.click(".primary");
    await b.waitForSelector("#list img");
    assert.equal(await b.innerText("b:first-of-type >> nth=0"), "café.bin");
    assert.ok(await b.evaluate(() => document.body.scrollWidth <= innerWidth));
    await b.route("https://accounts.google.com/gsi/client", (r) =>
      r.fulfill({
        contentType: "application/javascript",
        body: "window.google={accounts:{oauth2:{initTokenClient:({callback,error_callback})=>({requestAccessToken:()=>{if(!navigator.userActivation.isActive)throw Error('No gesture');const type=window.nextError.shift();if(type)error_callback({type});else callback({access_token:'test'})}})}}}",
      }),
    );
    let copies = 0;
    await b.route("https://www.googleapis.com/**", (route) => {
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers":
          "authorization,content-type,content-range",
        "Access-Control-Allow-Methods": "POST, PUT, OPTIONS",
        "Access-Control-Expose-Headers": "Location",
        Location: "https://www.googleapis.com/mock",
      };
      if (route.request().method() === "PUT") copies++;
      return route.fulfill({ headers, status: 200, body: "{}" });
    });
    await b.evaluate(() => {
      window.nextError = ["popup_failed_to_open", "popup_closed"];
      document.querySelector(".auto").click();
    });
    await b.getByText("Continue with Google", { exact: true }).click();
    await b.getByText(/Your browser blocked/).waitFor();
    await b.getByText("Copy transfer link", { exact: true }).waitFor();
    await b.click(".auto");
    await b.getByText(/closed before it finished/).waitFor();
    await b.click(".auto");
    await b.getByText("Saved to Google Drive", { exact: true }).waitFor();
    assert.equal(copies, 2);
    await b.goto(link);
    await b.waitForSelector("#list img");
    assert.ok(
      await b.locator("img").evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth;
      }),
    );
    const dl = b.waitForEvent("download");
    await b.locator(".action").first().click();
    assert.deepEqual(
      require("fs").readFileSync(await (await dl).path()),
      bytes,
    );
    console.log("Browser transfer passed");
  } finally {
    await browser.close();
  }
})();

const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{
const browser=await chromium.launch({channel:'chrome'})
try{
const a=await browser.newPage(),b=await browser.newPage({viewport:{width:375,height:780}})
const base=process.env.BASE||'http://localhost:3000/'
for(const p of [a,b]){p.setDefaultTimeout(20000);p.on('pageerror',console.error);await p.goto(base)}
const bytes=Buffer.from([0,255,14,61])
await a.setInputFiles('#picker',[{name:'café.bin',mimeType:'application/octet-stream',buffer:bytes},{name:'test.png',mimeType:'image/png',buffer:await a.screenshot()}])
a.on('response',async r=>{if(r.url().includes('/api/send')) console.log(r.status(),(await r.text()).slice(0,200))});await a.click('.primary')
const code=(await a.innerText('.code')).trim(), link=await a.inputValue('input')
const png=require('pngjs').PNG.sync.read(await a.locator('#qr').screenshot())
assert.equal(require('jsqr')(new Uint8ClampedArray(png.data),png.width,png.height).data,link)
await b.click('#receive')
await b.fill('input',code)
await b.click('.primary')
await b.waitForSelector('#list img')
assert.equal(await b.innerText('b:first-of-type >> nth=0'),'café.bin')
assert.ok(await b.evaluate(()=>document.body.scrollWidth<=innerWidth))
await b.locator('.drive').first().click()
await b.waitForSelector('.guide a')
await b.goto(link)
await b.waitForSelector('#list img')
assert.ok(await b.locator('img').evaluate(async img=>{await img.decode();return img.naturalWidth}))
const dl=b.waitForEvent('download')
await b.locator('.action').first().click()
assert.deepEqual(require('fs').readFileSync(await (await dl).path()),bytes)
console.log('Browser transfer passed')
}finally{await browser.close()}
})()


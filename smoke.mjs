import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const url = process.env.BROWSER_URL || 'http://127.0.0.1:8088'
const offline=process.argv.includes('--directory-only')
const browser = await chromium.launch({args:['--use-angle=metal','--enable-gpu']})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7000)
  const card = page.locator('#room-classic')
  await page.goto(url)
  await card.waitFor()
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:900})
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    if (process.env.CAPTURE) await page.screenshot({path:'/tmp/directory-'+width+'.png'})
  }
  await page.click('#publish')
  assert.equal(await page.locator('#hub pre code').count(),4)
  assert.equal(await page.locator('#hub pre code').first().evaluate(el=>getComputedStyle(el).textTransform),'none')
  await page.keyboard.press('Escape')
  await page.selectOption('#modeFilter',{label:'Bomb defusal'})
  assert.equal(await page.locator('article').count(),1)
  await page.selectOption('#availability',offline?'':'open')
  await page.selectOption('#order','name')
  assert(await card.isVisible())
  await page.click('#clear')
  await page.click('#saved')
  assert.equal(await card.count(),0)
  await page.click('#all')
  await card.locator('.star').click()
  await page.reload()
  await page.click('#saved')
  await card.waitFor()
  await page.fill('input','no such map')
  assert.equal(await card.count(),0)
  await page.fill('input','dust2')
  const score = Number(await card.locator('output').innerText())
  for (const [button,delta] of [['Upvote',1],['Downvote',-1],['Downvote',0]]) {
    await card.getByLabel(button).click()
    await page.waitForFunction(n=>document.querySelector('#room-classic output')?.value===String(n),score+delta)
  }
  if(offline){
    assert.equal(await card.locator('a[href]').count(),0)
    console.log('Directory-only checks passed')
  }else{
    await card.locator('a[href]').click()
    await page.waitForURL(/:8896\/$/)
    assert.match(await page.title(),/Dust II/)
    console.log('Layouts, search, favorites, vote replacement and launch passed at',url)
  }
} finally {
  await browser.close()
}

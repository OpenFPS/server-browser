import {chromium,firefox,webkit} from 'playwright-core'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {digest} from '../game/pages/policy.js'
import {game} from '../game/pages/project.js'
import {serve,checkGames} from '../game/pages/verify.mjs'
const site=await serve(readFileSync('dist/current','utf8').trim())
const directory=JSON.parse(site.files.get('directory.json'))
assert.equal(directory.release,null)
assert(!/__[A-Z]+__/.test(site.files.get('index.html').toString()),'Unfilled repository name')
// A game made by somebody else.
const code="export const info={name:'Gun game',version:'1.0.0',uses:['weapons']}\nexport const createMode=()=>({})"
const hash=await digest(Buffer.from(code))
const manifest={public:true,kind:'mod-v1',name:'demo/sky',sha:'1'.repeat(40),digest:hash,info:{name:'Gun game',version:'1.0.0',description:'The **knife** wins <b>',cover:'guns',uses:['weapons']}}
let b
try{
  const browser={chromium,firefox,webkit}[process.env.PAGES_BROWSER||'chromium']
  const gpu=browser===chromium&&process.env.PAGES_BROWSER
  const args=process.platform==='darwin'?['--enable-gpu','--use-angle=metal']:['--enable-gpu']
  b=await browser.launch(gpu?{args}:{})
  const p=await b.newPage()
  p.setDefaultTimeout(12000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  const url=site.base
  await p.route('https://api.github.com/**',route=>route.fulfill({json:[],headers:{'access-control-allow-origin':'*'}}))
  await p.goto(url)
  await p.waitForSelector('article')
  for(const width of [1440,390,320]){
    await p.setViewportSize({width,height:820})
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  assert.deepEqual(await p.locator('nav button').allTextContents(),['Browse','Multiplayer','Favorites','Publish'])
  // The grid is what people see first. The list is one click away and stays.
  const views=()=>p.evaluate(()=>[document.querySelector('#games').classList.contains('grid'),getComputedStyle(document.querySelector('#columns')).display!=='none'])
  await p.setViewportSize({width:1280,height:820})
  assert.deepEqual(await views(),[true,false])
  assert.equal(await p.textContent('#total'),'2 games')
  await p.click('#saved')
  assert.equal(await p.textContent('#total'),'0 favorites')
  await p.click('#all')
  await p.click('[data-view=list]')
  await p.reload()
  await p.waitForSelector('article')
  assert.deepEqual(await views(),[false,true])
  for(const width of [1440,390,320]){
    await p.setViewportSize({width,height:820})
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await p.click('[data-view=grid]')
  await p.locator('.details').first().click()
  await p.waitForSelector('dialog[open]')
  await p.keyboard.press('Escape')
  await p.evaluate(()=>{
    window.keys=[]
    Object.defineProperty(navigator,'getGamepads',{value:()=>[{mapping:'standard',axes:[0,0],buttons:Array.from({length:16},(_,i)=>({pressed:keys.includes(i)}))}]})
  })
  async function press(i){
    await p.evaluate(async i=>{
      window.keys=[i]
      await new Promise(requestAnimationFrame)
      window.keys=[]
      await new Promise(requestAnimationFrame)
    },i)
  }
  await press(4)
  await p.waitForSelector('#host')
  assert.equal(await p.getAttribute('#source','href'),'https://github.com/'+game)
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await press(1)
  await press(15)
  await press(0)
  assert.equal(await p.getAttribute('#live','aria-pressed'),'true')
  await p.click('#all')
  if(directory.solo){
    for(const map of ['dust2','office'])assert.equal(await p.locator('a[href="./'+map+'/"]').count(),1)
    await checkGames({b,browser,p,base:site.base,release:site.release,directory,errors})
    await p.click('#all')
  }
  await p.locator('.star').first().click()
  await p.reload()
  await p.click('#saved')
  assert.equal(await p.locator('article').count(),1)
  // Taking a star away must stick.
  await p.locator('.star').first().click()
  await p.reload()
  await p.click('#saved')
  assert.equal(await p.locator('article').count(),0)
  await p.setViewportSize({width:1280,height:800})
  if(directory.solo){
    await p.unroute('https://api.github.com/**')
    const reply=(route,json)=>route.fulfill({json,headers:{'access-control-allow-origin':'*'}})
    await p.route('https://api.github.com/**',route=>reply(route,route.request().url().includes('/forks?')?
      [{fork:true,has_pages:true,full_name:manifest.name,default_branch:'main'}]:{commit:{sha:manifest.sha}}))
    let release=manifest
    await p.route('https://demo.github.io/sky/release.json',route=>reply(route,release))
    await p.reload()
    await p.click('#all')
    const launch=p.locator('[data-room="demo/sky"] a')
    await launch.waitFor()
    assert.equal(new URL(await launch.evaluate(a=>a.href)).origin,new URL(url).origin)
    // A release that makes no sense may be a deployment under way: the last good one stays. A withdrawn one goes.
    for(const [change,left] of [[{kind:'html'},1],[{digest:'0'},1],[{public:false},0]]){
      release={...manifest,...change}
      await p.click('#scan')
      await p.waitForFunction(()=>!document.querySelector('#scan').disabled)
      assert.equal(await launch.count(),left)
    }
    // From the list to its question and into the match.
    release=manifest
    await p.click('#scan')
    await launch.waitFor()
    assert.match(await p.textContent('[data-room="demo/sky"]'),/Gun game.*by demo/s)
    if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/list.png'})
    await p.waitForFunction(()=>{const i=document.querySelector('[data-room="demo/sky"] img');return i.src.endsWith('/cover-guns.jpg')&&i.naturalWidth})
    await p.click('[data-room="demo/sky"] .details')
    assert.equal(await p.innerHTML('#info p'),'The <strong>knife</strong> wins &lt;b&gt;')
    await p.keyboard.press('Escape')
    const play=await b.newPage()
    await play.route('https://demo.github.io/sky/mods/'+hash+'.js',route=>route.fulfill({body:code,headers:{'access-control-allow-origin':'*'}}))
    await play.goto(await launch.evaluate(a=>a.href))
    await play.getByText('Version 1.0.0').waitFor({timeout:30000})
    await play.close()
    await p.route('https://api.github.com/**',route=>route.abort())
    await p.click('#scan')
    await p.waitForFunction(()=>document.querySelector('#discovery span').textContent.includes('unavailable or rate limited'))
    assert.equal(await launch.count(),1)
    assert.equal(await p.locator('iframe').count(),0)
  }
  assert.deepEqual(errors,[])
  console.log('Project paths, favorites, worker simulations, sandboxed community games and changed releases passed')
}finally{await b?.close();site.close()}

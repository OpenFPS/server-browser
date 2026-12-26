import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {localOrigin,endpoints,modes,parseRooms} from './game/pages/live.js'
import {browser} from './game/pages/project.js'
import {readFileSync,readdirSync} from 'node:fs'
const tunnel=process.argv.includes('--tunnel')
const deployed=process.argv.includes('--deployed')
assert(!(deployed&&tunnel),'Choose either the published site or a local artifact')
const remote=deployed||tunnel
const site=remote?'https://counter-strike.community/':localOrigin
const {api}=endpoints(remote?'public':'local',new URL(site).origin)
const files=new Set()
let artifact
if(tunnel){
  const root=readFileSync('dist/current','utf8').trim()
  assert.match(root,/^dist\/site-[a-zA-Z0-9]+$/)
  assert.equal(readFileSync(root+'/r/'+JSON.parse(readFileSync(root+'/releases.json'))[0].id+'/deployment.js','utf8').trim(),'export const live="public"','Build with LIVE_MATCHES=true first')
  for(const entry of readdirSync(root,{recursive:true,withFileTypes:true}))
    if(entry.isFile())files.add(entry.parentPath+'/'+entry.name)
  // Serve only built static files in the test browser. HTTPS and WSS go through Cloudflare.
  artifact=root
}
const status=async()=>parseRooms(await (await fetch(api)).json())
const initial=await status()
assert(modes.every(id=>initial.has(id)),'Start npm run live first')
for(const room of initial.values())assert.equal(room.players,0,'Use empty test rooms')
assert.equal((await fetch(api,{headers:{Origin:'https://example.org'}})).status,403)
assert.equal((await fetch(api,{method:'POST'})).status,404)
if(!deployed)for(const port of [8911,8912]){
  for(const path of ['/','/community/status','/community/private'])
    assert.equal((await fetch('http://127.0.0.1:'+port+path)).status,404)
}
const b=await chromium.launch({args:['--use-angle=metal','--enable-gpu','--disable-background-timer-throttling']})
const errors=[]
async function page(){
  const p=await b.newPage({viewport:{width:1280,height:760}})
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(30000)
  if(tunnel)await p.route(site+'**',route=>{
    let name=route.request().url().slice(site.length).split('?')[0]
    if(!name||name.endsWith('/'))name+='index.html'
    const path=artifact+'/'+name
    return files.has(path)?route.fulfill({path}):route.abort()
  })
  const response=await p.goto(site)
  assert.equal(response.status(),200)
  assert.equal(new URL(p.url()).origin,new URL(site).origin)
  await p.click('#live')
  await p.waitForSelector('#health[data-state=on]',{timeout:7000})
  assert.equal(await p.locator('#newRoom,#createRoom').count(),0)
  return p
}
async function setup(p,mode){
  await p.click('#all')
  await p.click('[data-room="'+mode+'"] .start')
  await p.click('#multiplayer')
  await p.waitForSelector('#roomName')
  assert.equal(new URL(p.url()).pathname,mode==='classic'?'/dust2/':'/quickdraw/')
  await p.setViewportSize({width:320,height:548})
  for(const option of ['private','friends','public']){
    await p.click('[data-kind='+option+']')
    assert(await p.locator('#admission').evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight))
  }
  await p.keyboard.press('Escape')
  await p.setViewportSize({width:1280,height:760})
  await p.waitForSelector('#admission',{state:'detached'})
  await p.click('#multiplayer')
  await p.evaluate(()=>window.lobbyMarker=true)
}
try{
  if(deployed){
    const res=await fetch(site+'directory.json',{redirect:'error',signal:AbortSignal.timeout(10000)})
    assert.equal(res.status,200)
    const build=await res.json()
    assert.equal(build.name.toLowerCase(),browser)
    assert.match(build.sha,/^[0-9a-f]{40}$/)
    if(process.env.EXPECTED_SHA)assert.equal(build.sha,process.env.EXPECTED_SHA)
    console.log('Published commit',build.sha)
  }
  const list=await page()
  for(const width of [320,390,820,1280]){
    await list.setViewportSize({width,height:800})
    assert(await list.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await list.click('#live')
  assert.equal(await list.locator('article').count(),0)
  for(const mode of modes){
    const clients=[]
    let session
    for(let n=0;n<2;n++){
      const p=await page()
      clients.push(p)
      if(!n){
        await setup(p,mode)
        await p.fill('#roomName','Test '+mode)
        await p.click('#createMatch')
        await p.waitForSelector('#roomLink')
        assert(await p.evaluate(()=>window.lobbyMarker))
        session=new URL(await p.inputValue('#roomLink')).searchParams.get('session')
        assert(session?.startsWith(mode+'-'))
      }else{
        await p.click('[data-room="'+session+'"] .joinLive')
      }
      if(mode==='classic'&&n===0){
        await p.click('#openArmory')
        await p.waitForSelector('#armory')
        assert(await p.evaluate(()=>getComputedStyle(document.querySelector('#panel')).backgroundImage.includes('linear-gradient')))
        await p.click('#dismiss')
      }
      await p.fill('#name','Test '+n)
      await p.click(mode==='classic'?'#teamChoices button >> nth='+n:'#rangeJoin')
      await p.waitForSelector('#hud:not([hidden])')
      if(mode==='classic')await p.waitForSelector('#net[data-physics=ophysics]')
      const labels='#score,#ammo,#status,#net,#task,#objective,#gear,#feed,#message,#radioLine'+(mode==='quickdraw'?',#rangeHud':'')
      const backgrounds=await p.locator(labels).evaluateAll(nodes=>nodes.filter(node=>{
        const css=getComputedStyle(node)
        return css.backgroundColor!=='rgba(0, 0, 0, 0)'||css.backgroundImage!=='none'
      }).map(node=>node.id))
      assert.deepEqual(backgrounds,[])
      assert.equal(await p.locator('#visibility').isVisible(),false)
      await list.click('#retryLive')
      assert.equal(await list.locator('[data-room="'+session+'"] h2').textContent(),'Test '+mode)
      await list.locator('[data-room="'+session+'"] strong').filter({hasText:(n+1)+' / '}).waitFor()
      assert.equal((await status()).get(session).players,n+1)
    }
    await clients[0].waitForFunction(()=>/\d+ ms/.test(document.querySelector('#net').textContent))
    // Here the browsers can always reach the host. Elsewhere it depends on the host's settings.
    if(!remote)for(const p of clients)await p.waitForFunction(()=>document.querySelector('#net').textContent.includes('WebRTC'))
    else await new Promise(resolve=>setTimeout(resolve,3000))
    console.log(mode,'connected over',await Promise.all(clients.map(async p=>(await p.textContent('#net')).match(/Web\w+/)?.[0])))
    if(mode==='quickdraw'){
      await clients[0].mouse.click(640,380)
      await clients[1].waitForFunction(()=>document.querySelector('#rangeHud').textContent.includes('Test 0'))
    }
    await Promise.all(clients.map(p=>p.close()))
    await list.click('#retryLive')
    await list.locator('[data-room="'+session+'"]').waitFor({state:'detached'})
    assert.equal((await status()).has(session),false)
    console.log(mode,'two rendered players joined, occupancy updated and seats released')
  }
  const owner=await page()
  await setup(owner,'classic')
  await owner.click('[data-kind=private]')
  await owner.fill('#roomName','Invite test')
  const password=crypto.randomUUID()
  await owner.fill('#passkey',password)
  await owner.click('#createMatch')
  await owner.waitForSelector('#roomLink')
  const invite=await owner.inputValue('#roomLink')
  assert(!invite.includes(password))
  await owner.click('#teamChoices button >> nth=0')
  await owner.waitForSelector('#hud:not([hidden])')
  const guest=await page()
  await guest.goto(invite)
  await guest.fill('#passkey','wrong-password')
  await guest.click('#admission button')
  await guest.locator('#load').filter({hasText:/Incorrect password/}).waitFor()
  assert.equal(await guest.locator('#roomLink:visible').count(),0)
  await guest.reload()
  await guest.fill('#passkey',password)
  await guest.click('#admission button')
  await guest.click('#teamChoices button >> nth=1')
  await guest.waitForSelector('#hud:not([hidden])')
  const directory=await (await fetch(api)).text()
  assert(!directory.includes('Invite test')&&!directory.includes(new URL(invite).searchParams.get('session')))
  await Promise.all([guest.close(),owner.close()])
  console.log('Private invite, wrong password rejection, successful admission and directory exclusion passed')
  if(remote){
    assert.deepEqual(errors,[])
    console.log('Public tunnel checks passed')
  }else{
    // Exercise all ten seats using the published transport without ten GPU contexts.
    const crowd=await b.newPage()
    await crowd.goto(localOrigin+'/dust2/')
    await crowd.evaluate(async()=>{
      const [{id}]=await fetch('/releases.json').then(r=>r.json()),release='/r/'+id
      const {connect}=await import(release+'/engine/public/transport.js')
      const {endpoints,localOrigin}=await import(release+'/live.js')
      const {geo}=await fetch(release+'/engine/public/map.json').then(r=>r.json())
      const url=endpoints('local',localOrigin).socket('classic')
      window.seats=new Set()
      for(let i=0;i<10;i++){
        let requested=false
        const link=connect(geo,msg=>{
          if(msg.lobby&&!requested){
            requested=true
            link.join({team:i%2,name:'Seat '+i,size:5,mode:'ws'})
          }
          if(msg.team!=null)seats.add(msg.id)
        },()=>{},url)
      }
    })
    await crowd.waitForFunction(()=>seats.size===10)
    await list.click('#retryLive')
    await list.uncheck('#openOnly')
    await list.locator('[data-room="classic"] strong').filter({hasText:'Full'}).waitFor()
    assert.equal(await list.locator('[data-room="classic"] .joinLive[href]').count(),0)
    await list.check('#openOnly')
    assert.equal(await list.locator('article').count(),0)
    await list.uncheck('#openOnly')
    await crowd.close()
    await list.click('#retryLive')
    await list.locator('[data-room="classic"]').waitFor({state:'detached'})
    console.log('5v5 capacity, full-room state and recovery passed')
    await list.route(api,r=>r.abort())
    await list.click('#retryLive')
    await list.getByText('API offline').waitFor()
    assert.equal(await list.locator('.joinLive').count(),0)
    await list.click('#all')
    assert.equal(await list.locator('article a.start[href]').count(),2)
    await list.unroute(api)
    await list.click("#live")
    await list.click('#retryLive')
    await list.waitForSelector('#health[data-state=on]')
    assert.deepEqual(errors,[])
    console.log('Directory isolation, outage and recovery passed')
  }
}finally{await b.close()}

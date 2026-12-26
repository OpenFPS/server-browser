import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {readFileSync} from 'node:fs'
const tunnel=process.argv.includes('--tunnel')
const forceTurn=process.argv.includes('--turn')
const site=tunnel||process.argv.includes('--deployed')?'https://counter-strike.community/':'http://127.0.0.1:8091/'
const root=tunnel?readFileSync('dist/current','utf8').trim():null
const b=await chromium.launch({args:['--use-angle=metal','--enable-gpu','--disable-background-timer-throttling']})
const errors=[]
async function page(){
  const p=await b.newPage()
  p.setDefaultTimeout(35000)
  await p.addInitScript(force=>{
    const Native=window.RTCPeerConnection
    window.RTCPeerConnection=class extends Native{
      constructor(config){
        super(force?{...config,iceTransportPolicy:'relay'}:config)
        window.testConnection=this
      }
    }
  },forceTurn)
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  p.on('console',m=>{if(m.type()==='error')console.error(m.text().split('#')[0].slice(0,160))})
  if(tunnel)await p.route(site+'**',route=>{
    const path=new URL(route.request().url()).pathname
    return route.fulfill({path:root+path+(path.endsWith('/')?'index.html':'')}).catch(()=>route.abort())
  })
  return p
}
try{
  for(const slug of ['dust2','quickdraw']){
    const host=await page()
    await host.goto(site+slug+'/')
    await host.click('#multiplayer')
    await host.click('[data-kind=friends]')
    await host.click('#direct')
    await host.waitForSelector('#roomLink')
    const invite=await host.inputValue('#roomLink')
    assert(/^#[a-f0-9]{48}$/.test(new URL(invite).hash))
    async function play(p,n){
      await p.fill('#name','Test '+n)
      await p.click(slug==='dust2'?'#teamChoices button >> nth='+n:'#rangeJoin')
      await p.waitForSelector('#hud:not([hidden])')
      if(slug==='dust2')await p.waitForSelector('#net[data-physics=ophysics]')
    }
    await play(host,0)
    for(const option of ['direct','relay']){
      const guest=await page()
      await guest.goto(invite)
      if(option==='relay'){
        await guest.check('#handoff')
        // Only a host loads this. Becoming one must survive a slow download.
        if(!tunnel)await guest.context().route('**/engine/nav.json',async route=>{
          await new Promise(resolve=>setTimeout(resolve,4000))
          await route.continue().catch(()=>{})
        })
      }
      await guest.click('#'+option)
      await play(guest,1)
      await guest.waitForFunction(label=>document.querySelector('#net')?.textContent.includes(label),option==='direct'?(forceTurn?'TURN':'P2P'):'Relay')
      await host.waitForFunction(()=>document.querySelector('#net').textContent.includes('1 guest'))
      console.log(slug,option,'host and guest playing')
      if(option==='direct'){
        if(forceTurn){
          for(const endpoint of [host,guest]){
            await endpoint.waitForFunction(async()=>{
              const stats=await testConnection.getStats()
              const transport=[...stats.values()].find(s=>s.type==='transport'&&s.selectedCandidatePairId)
              const pair=stats.get(transport?.selectedCandidatePairId)
              const candidate=stats.get(pair?.localCandidateId)
              return candidate?.candidateType==='relay'&&pair.state==='succeeded'&&
                pair.bytesReceived>1000&&pair.bytesSent>1000&&
                [...stats.values()].some(c=>c.type==='data-channel'&&c.label==='motion'&&c.messagesReceived>5&&c.messagesSent>5)
            })
          }
          console.log(slug,'TURN selected on both endpoints with two-way motion traffic')
        }
        await guest.evaluate(()=>testConnection.close())
        await guest.waitForFunction(()=>document.querySelector('#net').textContent.includes('Relay'))
        const clock=await guest.textContent('#score')
        await guest.waitForFunction(old=>document.querySelector('#score').textContent!==old,clock)
        assert(await guest.isVisible('#hud'))
        console.log(slug,'forced direct disconnect switched to relay')
        await guest.close()
        await host.waitForFunction(()=>document.querySelector('#net').textContent.includes('0 guest'))
      }else{
        await host.close()
        await guest.waitForFunction(()=>document.querySelector('#net').textContent.includes('after handoff'))
        const clock=await guest.textContent('#score')
        await guest.waitForFunction(old=>document.querySelector('#score').textContent!==old,clock)
        const next=await page()
        await next.goto(invite)
        await next.click('#relay')
        await play(next,0)
        await guest.waitForFunction(()=>document.querySelector('#net').textContent.includes('1 guest'))
        console.log(slug,'new host resuming play and accepting original invite')
        guest.once('dialog',d=>d.accept())
        await guest.evaluate(()=>Array.from(document.querySelectorAll('#pauseMenu button')).find(b=>b.textContent==='End room for everyone').click())
        await next.waitForFunction(()=>!document.querySelector('#retry').hidden)
        console.log(slug,'host ended room without triggering another handoff')
        await next.close()
        await guest.close()
      }
    }
  }
  const host=await page()
  const drill={title:'Community test',goal:4,seconds:45,radius:18,distances:[300,750],guns:['scout']}
  const params=new URLSearchParams({preset:JSON.stringify(drill),fork:'example/test'})
  await host.goto(site+'quickdraw/?'+params)
  await host.click('#multiplayer')
  assert.equal(await host.textContent('#roomTitle'),drill.title)
  await host.click('#relay')
  await host.waitForSelector('#roomLink')
  const invite=await host.inputValue('#roomLink')
  await host.click('#rangeJoin')
  await host.waitForSelector('#hud:not([hidden])')
  const guest=await page()
  const altered=new URL(invite)
  altered.searchParams.set('drill',JSON.stringify({...drill,goal:9}))
  await guest.goto(altered.href)
  await guest.click('#relay')
  await guest.locator('#load').filter({hasText:/builds differ/}).waitFor()
  await guest.goto(invite)
  await guest.click('#relay')
  await guest.locator('#roster').filter({hasText:/First to 4 targets/}).waitFor()
  await guest.click('#rangeJoin')
  await guest.waitForSelector('#hud:not([hidden])')
  await Promise.all([guest.close(),host.close()])
  console.log('Community drill matched settings, rejected edited invite and played')
  assert.deepEqual(errors,[])
}finally{await b.close()}

// A real worker and ten transport clients without the GPU cost of ten scenes.
// Everything stays on loopback, including ICE discovery.
import {chromium} from 'playwright-core'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {servePeers} from './peers.mjs'

const root=readFileSync('dist/current','utf8').trim()
assert.match(root,/^dist\/site-[a-zA-Z0-9]+$/)
const release='/r/'+JSON.parse(readFileSync(root+'/releases.json'))[0].id
const server=createServer()
server.listen(0,'127.0.0.1')
await once(server,'listening')
const host='127.0.0.1:'+server.address().port,site='http://'+host
const sockets=[]
server.on('upgrade',(_,socket)=>sockets.push(socket))
const stop=servePeers(server,site,host)
let browser
try{
  browser=await chromium.launch({args:['--disable-background-timer-throttling']})
  const page=await browser.newPage()
  page.on('pageerror',e=>console.error(e.message))
  await page.route(site+'/**',r=>{
    const path=new URL(r.request().url()).pathname
    if(path==='/')return r.fulfill({contentType:'text/html',body:'<details id="invite"><summary>Invite</summary><input id="roomLink"></details>'})
    if(!path.startsWith('/engine/')&&!path.startsWith(release+'/'))return r.abort()
    return r.fulfill({path:root+path})
  })
  await page.goto(site)
  await page.evaluate(async release=>{
    const Native=RTCPeerConnection
    window.RTCPeerConnection=class extends Native{constructor(){super({iceServers:[]})}}
    const {progress}=await import(release+'/engine/progress.js')
    const {friends}=await import(release+'/engine/public/peers.js')
    const {packLook,readLook,defaults}=await import(release+'/engine/public/look.js')
    const url='ws://'+location.host+'/v1/rooms'
    window.clients=[]
    function connect(n,key){
      const c={seq:0}
      const store=progress('/seat'+n+'/','classic')
      const code=n%2?'usp':'glock18'
      store.solo({ladder:44,kills:{[code]:10},glove:1,skins:{[code]:1}})
      clients.push(c)
      c.net=friends({key,url,handoff:true,direct:n%3!==1},'classic',s=>{
        store.online(s)
        if(s.lobby&&!c.requested){
          c.requested=true
          c.net.join(store.join({team:n%2,name:'Client '+n,size:5,model:n%4}))
          if(!n)for(let j=1;j<10;j++)connect(j,new URL(s.invite).hash.slice(1))
        }
        if(s.team!=null){c.id=s.id;c.net.command({look:packLook({...defaults,shape:'ring',length:n+1})})}
        if(s.players){
          if(s.physics!=='ophysics')c.error='Missing OPhysics'
          const me=s.players[c.id]
          if(me.glove!==1||me.model!==n%4||me.finish!==1)c.error='Loadout lost on seat '+n
          // The crosshairs of the people on this side, as told to them.
          c.looks=s.players.filter(a=>s.human[a.id]&&a.team===me.team).map(a=>readLook(a.look)).filter(l=>l?.shape==='ring').map(l=>l.length).sort((a,b)=>a-b).join()
          c.frame=s.frame
          c.ack=s.acks[c.id]
          c.count=s.human.filter(Boolean).length
          c.net.input({seq:++c.seq,round:s.round,f:1,yaw:0,weapon:1})
        }
      },(reason,closed)=>{if(closed)c.error=reason},store.rejoin)
    }
    connect(0,'new')
  },release)
  await page.waitForFunction(()=>clients.length===10&&clients.every(c=>c.count===10&&c.ack>40)&&
    clients.slice(1).filter(c=>c.net.info().startsWith('P2P')).length===6)
  const result=await page.evaluate(()=>clients.map(c=>[c.id,c.net.info(),c.error]))
  assert.equal(new Set(result.map(r=>r[0])).size,10)
  assert(result.every(r=>!r[2]))
  await page.evaluate(()=>{window.before=clients.map(c=>c.ack)})
  sockets[1].destroy()
  await page.waitForFunction(()=>clients.every((c,i)=>c.count===10&&c.ack>before[i]+40))
  assert.equal(sockets.length,11)
  await page.waitForFunction(()=>clients.every((c,n)=>c.looks===(n%2?'2,4,6,8,10':'1,3,5,7,9')))
  console.log('Everybody sees the crosshairs of their teammates')
  console.log('Guest signaling drop recovered without a seat change')
  await page.evaluate(()=>{
    window.before=clients.map(c=>c.seq)
    clients[0].net.close()
  })
  await page.waitForFunction(()=>clients.slice(1).every((c,i)=>c.count===9&&c.ack>before[i+1]+10))
  assert.equal(await page.evaluate(()=>clients.filter(c=>c.net.info().includes('after handoff')).length),1)
  assert(await page.evaluate(()=>clients.slice(1).every(c=>!c.error)))
  await page.waitForFunction(()=>clients.slice(1).every((c,i)=>c.looks===(i%2?'3,5,7,9':'2,4,6,8,10')))
  console.log('Handoff preserved nine guest seats, cosmetics and continued input acknowledgments')
  console.log('Browser host and nine guests · six direct and three relayed · all seats acknowledged')
}finally{
  await browser?.close()
  stop()
  server.close()
}

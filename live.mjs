// A read-only directory for the public matches, which run in a process of their own.
// It reports how many play, and nothing else.
import {servePeers} from './peers.mjs'
import {matchRelay} from './turn.mjs'
import {createServer} from 'node:http'
import {fork} from 'node:child_process'
import {resolve} from 'node:path'
import {liveGames,localOrigin,modes,parseRooms,publicOrigin,sessionMode,siteOrigins} from './game/pages/live.js'
import {preview} from './live-preview.mjs'
import {scan,catalog,remembered,restored,patience} from './pages/forks.js'
import {community,credentials,store} from './community.mjs'
const ratings=store(process.env.COMMUNITY_DB||'community.db')
const saved=ratings.listed()
let published,games=new Set(),known=restored(saved.games),scannedAt=saved.at,failed=0
function publish(){
  const removed=new Set(ratings.removed().map(r=>r.game)),rows=known.filter(row=>!removed.has(row.id))
  games=new Set(rows.map(row=>row.id))
  published=JSON.stringify(catalog(rows,failed))
}
if(scannedAt)publish()
// Only data from opted-in SDK releases. No client-selected URLs or code.
async function discover(){
  try{
    const found=await scan(),now=Date.now()
    known=remembered(known,found,now)
    failed=found.missed.length
    scannedAt=now
    ratings.list(known,now)
  }catch{console.warn('Community discovery unavailable. Retrying later.')}
  // Also when GitHub is away, so that a game removed meanwhile goes.
  if(scannedAt)publish()
  if(!stopping)setTimeout(discover,600000).unref()
}
const production=process.argv.includes('--public')
const origin=production?(process.env.SITE_ORIGIN||siteOrigins[0]):localOrigin
if(production&&!siteOrigins.includes(origin))throw Error('Unknown site origin')
const site=!production&&process.argv.includes('--preview')?preview():null
const address='127.0.0.1'
const seen=new Map(),children=new Set()
let stopping=false
const app=credentials()
if(production)console.log(app?'Votes with GitHub sign-in are on':'Votes are off. See docs/ratings.md')
const rate=community({ratings,app,site:origin,self:production?publicOrigin:'http://'+address+':8093',listed:()=>games})
const api=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  if(req.headers.host===address+':8093'&&rate(req,res))return
  const listing=req.url==='/v1/rooms?catalog=1'
  if(req.headers.host!==address+':8093'||(!listing&&req.url!=='/v1/rooms')||req.method!=='GET'){
    res.writeHead(404);return res.end()
  }
  if(req.headers.origin&&req.headers.origin!==origin){res.writeHead(403);return res.end()}
  res.setHeader('Access-Control-Allow-Origin',origin)
  res.setHeader('Content-Type','application/json')
  if(listing){
    if(!published||Date.now()-scannedAt>patience){res.writeHead(503);return res.end()}
    return res.end(published)
  }
  const rooms=[]
  for(const id of [...modes,...[...seen.keys()].filter(sessionMode)]){
    const status=seen.get(id)
    if(status&&performance.now()-status.time<5500)rooms.push({id,...status.room})
  }
  res.end(JSON.stringify({version:1,rooms}))
})
const closePeers=servePeers(api,origin)
// How browsers can reach the matches over WebRTC. Children never see the TURN key.
let ice
const stopRelay=matchRelay(production,next=>{
  ice=next
  for(const child of children)if(child.connected)child.send({ice})
})
function stop(code){
  if(stopping)return
  stopping=true
  process.exitCode=code
  closePeers()
  stopRelay()
  site?.close()
  api.close()
  ratings.close()
  for(const child of children)child.kill()
}
process.once('SIGTERM',()=>stop(0))
process.once('SIGINT',()=>stop(0))
function startRoom(id,attempt=0){
    if(stopping)return
    const start=performance.now()
    const env={PORT:String(liveGames[id].port),LIVE_MODE:id,GAME_MAP:liveGames[id].map,LIVE_ORIGIN:origin}
    if(process.env.GAME_MIX)env.GAME_MIX=process.env.GAME_MIX
    const child=fork(resolve('game/runtime/server.mjs'),[],{cwd:resolve('game/runtime'),env,execArgv:[]})
    children.add(child)
    if(ice)child.send({ice})
    // It reports every two seconds. One that falls silent hangs, and a new one can take over.
    let silent=-12
    const watch=setInterval(()=>{
      if(++silent<=6)return
      console.error(id+' does not respond')
      child.kill('SIGKILL')
    },5000)
    child.on('message',message=>{
      silent=0
      const key=message.room??id
      if(sessionMode(key)===id){
        if(message.removed||!message.players){seen.delete(key);return}
      }else if(key!==id)return
      try{
        const room=parseRooms({version:1,rooms:[{...message,id:key}]}).get(key)
        seen.set(key,{time:performance.now(),room})
      }catch{seen.delete(key)}
    })
    child.on('error',err=>console.error(err.message))
    child.once('close',()=>{
      clearInterval(watch)
      children.delete(child)
      seen.delete(id)
      for(const key of seen.keys())if(sessionMode(key)===id)seen.delete(key)
      if(stopping)return
      if(performance.now()-start>30000)attempt=0
      const delay=Math.min(30000,1000*2**attempt)
      console.error(id+' stopped. Retrying in '+delay+' ms')
      setTimeout(()=>startRoom(id,attempt+1),delay).unref()
    })
}
api.listen(8093,address,()=>{
  console.log('Match directory http://127.0.0.1:8093/v1/rooms accepting '+origin)
  if(production)discover()
  for(const id of modes)startRoom(id)
})

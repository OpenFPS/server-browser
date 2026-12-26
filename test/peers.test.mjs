import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import WebSocket from 'ws'
import {servePeers} from '../peers.mjs'

test('invite broker binds identities, enforces the build and frees all seats on host exit',{timeout:10000},async t=>{
  const server=createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address='127.0.0.1:'+server.address().port
  const origin='http://127.0.0.1:8091',url='ws://'+address+'/v1/rooms'
  const stop=servePeers(server,origin,address)
  t.after(()=>{stop();server.close()})
  const wrong=new WebSocket(url,'friends-v1',{origin:'https://example.org'})
  assert.match((await once(wrong,'error'))[0].message,/401/)
  const next=async s=>JSON.parse((await once(s,'message'))[0])
  const send=(s,msg)=>s.send(JSON.stringify(msg))
  async function connect(key,mode='classic',build='a'.repeat(40)){
    const s=new WebSocket(url,'friends-v1',{origin})
    await once(s,'open')
    send(s,{key,mode,build})
    return s
  }
  const owner=await connect('new')
  const {created:key}=await next(owner)
  assert.match(key,/^[0-9a-f]{48}$/)
  assert.equal((await once(await connect(key,'quickdraw'),'close'))[0],4011)
  assert.equal((await once(await connect(key,'classic','b'.repeat(40)),'close'))[0],4013)
  const guests=[]
  for(let id=1;id<=9;id++){
    const joined=next(owner)
    const guest=await connect(key)
    assert.deepEqual(await next(guest),{accepted:true})
    assert.deepEqual(await joined,{joined:id})
    guests.push(guest)
  }
  assert.equal((await once(await connect(key),'close'))[0],4012)
  send(guests[0],{to:2,from:7,data:'motion',frame:true})
  assert.deepEqual(await next(owner),{from:1,data:'motion',frame:true})
  send(owner,{to:2,data:'snapshot',frame:true})
  assert.deepEqual(await next(guests[1]),{from:0,data:'snapshot',frame:true})
  const left=next(owner)
  guests.pop().close()
  assert.deepEqual(await left,{left:9})
  const joined=next(owner)
  const replacement=await connect(key)
  await next(replacement)
  assert.deepEqual(await joined,{joined:10})
  const closed=once(replacement,'close')
  owner.close()
  assert.equal((await closed)[0],4011)
  assert.equal((await once(await connect(key),'close'))[0],4011)
})

test('TURN settings limit lifetime, allowed destinations and issuance rate',async()=>{
  const {turnProvider}=await import('../turn.mjs')
  assert.equal(turnProvider({}),null)
  assert.throws(()=>turnProvider({TURN_KEY_ID:'bad'}))
  const env={TURN_KEY_ID:'a'.repeat(32),TURN_KEY_API_TOKEN:'test-only'}
  let calls=0
  const provide=turnProvider(env,async(url,options)=>{
    calls++
    assert.equal(JSON.parse(options.body).ttl,3600)
    assert.equal(options.redirect,'error')
    assert.equal(options.headers.Authorization,'Bearer test-only')
    return {ok:true,json:async()=>({iceServers:[{
      urls:['turns:turn.cloudflare.com:443?transport=tcp','turn:example.org:3478?transport=udp'],
      username:'temporary',credential:'placeholder',unexpected:true
    }]})}
  })
  for(let i=0;i<24;i++)assert.deepEqual(await provide(),[{
    urls:['turns:turn.cloudflare.com:443?transport=tcp'],username:'temporary',credential:'placeholder'
  }])
  assert.deepEqual(await provide(),[])
  assert.equal(calls,24)
  assert.deepEqual(await turnProvider(env,async()=>{throw Error('offline')})(),[])
})

test('public matches only ever offer the relay, with fresh credentials, or nothing',async()=>{
  const {matchRelay}=await import('../turn.mjs')
  const said=[],asked=[],all=['turn:turn.cloudflare.com:3478?transport=udp','turns:turn.cloudflare.com:443?transport=tcp']
  const provide=async ttl=>{asked.push(ttl);return [{urls:all,username:'u',credential:'c'}]}
  matchRelay(true,x=>said.push(x),{},provide)()
  await new Promise(setImmediate)
  assert.deepEqual(said,[],'stopped before the answer came')
  const stop=matchRelay(true,x=>said.push(x),{},provide)
  await new Promise(setImmediate)
  assert.deepEqual(said,[{iceServers:[{urls:[all[0]],username:'u',credential:'c'}],iceTransportPolicy:'relay'}])
  assert.deepEqual(asked,[172800,172800])
  stop()
  matchRelay(true,x=>said.push(x),{},async()=>[])()
  matchRelay(true,x=>said.push(x),{})()
  matchRelay(true,x=>said.push(x),{MATCH_RTC:'off'},provide)()
  matchRelay(false,x=>said.push(x),{MATCH_RTC:'off'})()
  await new Promise(setImmediate)
  assert.equal(said.length,1)
  matchRelay(false,x=>said.push(x),{})()
  assert.deepEqual(said[1],{iceServers:[]})
})

test('one visitor cannot take every room, connection or relay credential',{timeout:10000},async t=>{
  const server=createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address='127.0.0.1:'+server.address().port,origin='http://127.0.0.1:8091'
  let issued=0
  const stop=servePeers(server,origin,address,async()=>{issued++;return []})
  t.after(()=>{stop();server.close()})
  async function connect(who,key='new'){
    const s=new WebSocket('ws://'+address+'/v1/rooms','friends-v1',{origin,headers:{'CF-Connecting-IP':who}})
    s.over=new Promise(r=>{s.on('close',r);s.on('error',()=>r('refused'))})
    s.first=new Promise(r=>s.once('message',d=>r(JSON.parse(d))))
    await Promise.race([once(s,'open').catch(()=>{}),s.over])
    if(s.readyState===1)s.send(JSON.stringify({key,mode:'classic',build:'a'.repeat(40),direct:true}))
    return s
  }
  const mine=[]
  for(let n=0;n<3;n++){const s=await connect('203.0.113.1');assert((await s.first).created);mine.push(s)}
  assert.equal(await (await connect('203.0.113.1')).over,4012)
  const other=await connect('203.0.113.2'),{created}=await other.first
  assert(created)
  // Closing a room gives it back.
  mine[0].close();await mine[0].over
  await new Promise(r=>setTimeout(r,50))
  assert((await (await connect('203.0.113.1')).first).created)
  for(let n=0;n<40;n++){const s=await connect('203.0.113.3',created);await Promise.race([s.first,s.over]);s.terminate();await s.over}
  assert(issued>=20&&issued<=25,'issued '+issued)
  const held=[]
  for(let n=0;n<30;n++){const s=new WebSocket('ws://'+address+'/v1/rooms','friends-v1',{origin,headers:{'CF-Connecting-IP':'203.0.113.4'}});await once(s,'open');held.push(s)}
  assert.equal(await (await connect('203.0.113.4')).over,'refused')
  assert((await (await connect('203.0.113.5')).first).created)
  for(const s of held)s.terminate()
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import WebSocket from 'ws'
import {servePeers} from '../peers.mjs'
const origin='http://127.0.0.1:8091'
async function until(check,what,ms=9000){
 for(const end=performance.now()+ms;performance.now()<end;await new Promise(r=>setTimeout(r,20)))if(check())return
 assert.fail('Timed out: '+what)
}
test('a host whose connection breaks gets the room back, and a guest takes over if not',{timeout:30000},async t=>{
 const server=createServer().listen(0,'127.0.0.1');await once(server,'listening')
 const address='127.0.0.1:'+server.address().port,stop=servePeers(server,origin,address,null)
 t.after(()=>{stop();server.close()})
 async function open(message){
  const s=new WebSocket('ws://'+address+'/v1/rooms','friends-v1',{origin}),got=[]
  s.on('message',m=>got.push(JSON.parse(m)));s.got=got
  await once(s,'open');s.say=m=>s.send(JSON.stringify(m));s.say({mode:'classic',build:'a'.repeat(40),recover:true,...message})
  s.next=async key=>{await until(()=>got.some(m=>key in m),key,12000);return got.splice(got.findIndex(m=>key in m),1)[0]}
  return s
 }
 const host=await open({key:'new'}),{created:key,ticket}=await host.next('created')
 const guest=await open({key,handoff:true}),other=await open({key});await other.next('accepted')
 host.say({saved:{seats:[0,1],round:3,score:[1,1]}})
 await new Promise(r=>setTimeout(r,50))
 host.terminate();other.close()
 await new Promise(r=>setTimeout(r,300))
 const back=await open({key,resume:ticket}),told=await back.next('returned')
 assert.deepEqual(told.guests,[1]);assert.notEqual(told.ticket,ticket)
 guest.say({data:'hello'});assert.deepEqual(await back.next('data'),{from:1,data:'hello',frame:false})
 back.say({to:1,data:'hi'});assert.equal((await guest.next('data')).data,'hi')
 // An old ticket is worth nothing.
 const thief=await open({key,resume:ticket});assert.equal((await once(thief,'close'))[0],4015)
 back.terminate()
 const {saved}=await guest.next('promoted');assert.deepEqual(saved,{seats:[null,0],round:4,score:[1,1]})
 // The host is gone before its next save: the guest who just joined still takes over.
 const quick=await open({key:'new'}),room=(await quick.next('created')).created
 quick.say({saved:{seats:[0,null],round:1,score:[0,0]}})
 const late=await open({key:room,handoff:true});await late.next('accepted')
 quick.close();assert.deepEqual((await late.next('promoted')).saved.seats,[null,null])
})

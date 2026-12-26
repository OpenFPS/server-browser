import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {listing, probe} from '../catalog.mjs'
import {createServer} from 'node:http'

const sample = readFileSync('game/listings/classic.env','utf8')
test('explicit public opt-in',()=>{
  assert.equal(listing('classic.env',sample).port,8896)
  for(const flag of ['false','1','']) assert.equal(listing('x.env',sample.replace('true',flag)),null)
})
test('reject unexpected destinations and cover paths',()=>{
  for(const extra of ['COVER=../secret.png','GAME_PORT=80','GAME_PORT=https://example.org'])
    assert.throws(()=>listing('x.env',sample+extra))
})
test('match capacity, invite, invalid and offline states',async t=>{
  const state = {players:2,capacity:4,active:true,listed:true}
  const server = createServer((req,res)=>res.end(JSON.stringify(state)))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const {port} = server.address()
  assert.deepEqual(await probe(port),{players:2,capacity:4,active:true})
  state.listed=false
  assert.deepEqual(await probe(port),{hidden:true})
  state.listed=true
  state.players=7
  assert.equal(await probe(port),null)
  await new Promise(resolve=>server.close(resolve))
  assert.equal(await probe(port),null)
})

import {describe,test} from 'node:test'
import assert from 'node:assert/strict'
import {parting} from '../game/test/parity/play.mjs'
const PARITY_BROKER=new URL('parity-broker.mjs',import.meta.url).href
describe('friends rooms play the same match as every other connection',{concurrency:true,timeout:300000},()=>{
  for(const path of ['friends','relay'])test(path==='relay'?'relayed by the broker':'direct',async()=>{
    assert.equal(await parting(['direct',2],[path,2,{PARITY_BROKER}]),'')
  })
})

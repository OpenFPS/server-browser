import test from 'node:test'
import assert from 'node:assert/strict'
import {broken} from '../check-games.mjs'
test('only a game that this release would break stops it',async()=>{
  const games=['fine','new','old'].map(name=>({name,file:name}))
  let made=0
  const play=async(engine,file)=>file==='old'||file==='new'&&engine!=='before'?'broke':''
  assert.deepEqual(await broken(games,async()=>{made++;return 'before'},play),[{name:'new',why:'broke'}])
  assert.equal(made,1)
  // Nothing to compare with: better to stop and look.
  assert.deepEqual((await broken(games,async()=>null,play)).map(g=>g.name).sort(),['new','old'])
  assert.deepEqual(await broken([games[0]],()=>assert.fail('not needed'),play),[])
})

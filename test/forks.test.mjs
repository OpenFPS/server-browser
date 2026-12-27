import test from 'node:test'
import assert from 'node:assert/strict'
import {scan} from '../pages/forks.js'
import {digest} from '../game/pages/policy.js'
import {preset} from '../game/pages/preset.js'
const primary=['scout']
const config={title:'Our drill',goal:6,seconds:60,radius:18,distances:[250,800],guns:primary}
const sha='a'.repeat(40)
const record={name:'abc/scout',sha,kind:'range-v1',public:true,config,digest:await digest(Buffer.from(JSON.stringify(config))),
  TITLE:'Scout',MODE:'Drill',MAP:'Long A',DESCRIPTION:'Two distances',VERSION:'1.0.0'}
const fork={full_name:record.name,fork:true,has_pages:true,default_branch:'main',stargazers_count:3}
function fixture(r,head=sha){
  return scan(primary,async url=>{
    if(url.includes('/forks?'))return [fork,{...fork,private:true},{...fork,archived:true}]
    if(url==='https://abc.github.io/scout/release.json')return r
    assert.equal(url,'https://api.github.com/repos/abc/scout/branches/main')
    return {commit:{sha:head}}
  })
}
test('current opt-in fork can contribute a data-only range',async()=>{
  const result=await fixture(record)
  assert.equal(result.rows.length,1)
  assert.deepEqual(result.rows[0].preset,config)
  assert.equal(result.rows[0].stars,3)
  assert.equal((await fixture({...record,kind:'html'})).rows.length,0)
})
test('private, outdated, changed, mismatched and malformed forks stay out',async()=>{
  assert.equal((await fixture(record,'b'.repeat(40))).rows.length,0)
  for(const change of [{name:'abc/other'},{public:false},{digest:'0'.repeat(64)},{config:{...config,goal:500}}])
    assert.equal((await fixture({...record,...change})).rows.length,0)
  for(const change of [{script:'ignored'},{url:'https://example.com'},{guns:['invalid']},{distances:[801]},{guns:Array(33).fill('scout')},{title:'\u202e'}])
    assert.throws(()=>preset({...config,...change},primary))
})
test('hosting is opt-in and bound to an immutable release',async()=>{
  const first=await fixture(record)
  assert.equal(first.rows[0].room,null)
  const one=await fixture({...record,multiplayer:true})
  assert.match(one.rows[0].room,/^range-[a-f0-9]{64}$/)
  const head='f'.repeat(40)
  const two=await fixture({...record,sha:head,multiplayer:true},head)
  assert.notEqual(one.rows[0].room,two.rows[0].room)
})

test('shared directory reconstructs room IDs and rejects changed data',async()=>{
  const {catalog,readCatalog}=await import('../pages/forks.js')
  const {rows}=await fixture({...record,multiplayer:true})
  const data=catalog(rows,0)
  data.releases[0].url='https://example.org'
  data.releases[0].room='classic'
  assert.deepEqual((await readCatalog(data,primary)).rows,rows)
  await assert.rejects(readCatalog({...data,releases:[...data.releases,...data.releases]},primary))
  data.releases[0].config.radius++
  await assert.rejects(readCatalog(data,primary))
})

const game={public:true,kind:'mod-v1',name:record.name,sha,digest:'c'.repeat(64),info:{name:'Gun game',version:'2.0.0',description:'',uses:['weapons']}}
test('a community game is listed under its maker, by the hash of its file',async()=>{
  const {rows}=await fixture(game),[r]=rows
  assert.deepEqual([r.TITLE,r.maker,r.id,r.digest,r.room],['Gun game','abc','abc/scout',game.digest,null])
  for(const change of [{digest:'x'},{info:{...game.info,uses:['files']}},{info:{...game.info,name:'a\u202e'}},{public:false},{name:'abc/other'}])
    assert.equal((await fixture({...game,...change})).rows.length,0)
  assert.equal((await fixture(game,'b'.repeat(40))).rows.length,0)
  const {catalog,readCatalog}=await import('../pages/forks.js'),data=catalog(rows,0)
  assert.deepEqual((await readCatalog(data,primary)).rows,rows)
  data.releases[0].info.name=''
  await assert.rejects(readCatalog(data,primary))
})

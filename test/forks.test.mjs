import test from 'node:test'
import assert from 'node:assert/strict'
import {scan,catalog,readCatalog,remembered,restored,patience} from '../pages/forks.js'
const sha='a'.repeat(40),name='abc/scout'
const fork={full_name:name,fork:true,has_pages:true,default_branch:'main',stargazers_count:3}
function fixture(r){
  return scan(async url=>{
    if(url.includes('/forks?'))return [fork,{...fork,private:true},{...fork,archived:true}]
    assert.equal(url,'https://abc.github.io/scout/release.json')
    if(r instanceof Error)throw r
    return r
  })
}
const game={public:true,kind:'mod-v1',name,sha,digest:'c'.repeat(64),info:{name:'Gun game',version:'2.0.0',description:'',uses:['weapons']}}
test('a community game is listed under its maker, by the hash of its file',async()=>{
  const {rows}=await fixture(game),[r]=rows
  assert.deepEqual([r.TITLE,r.maker,r.id,r.digest,r.stars],['Gun game','abc','abc/scout',game.digest,3])
  for(const change of [{digest:'x'},{info:{...game.info,uses:['files']}},{info:{...game.info,name:'a\u202e'}},{public:false},{name:'abc/other'},{kind:'html'},{kind:'range-v1'}])
    assert.equal((await fixture({...game,...change})).rows.length,0)
  const data=catalog(rows,0)
  assert.deepEqual(readCatalog(data).rows,rows)
  assert.throws(()=>readCatalog({...data,version:2}))
})
test('the shared list drops links, duplicates and drills of an older match host',async()=>{
  const {rows}=await fixture(game),data=catalog(rows,0)
  data.releases[0].url='https://example.org'
  assert.deepEqual(readCatalog(data).rows,rows)
  assert.deepEqual(readCatalog({...data,releases:[{kind:'range-v1',name:'x/y'},...data.releases]}).rows,rows)
  assert.deepEqual(readCatalog({...data,releases:[...data.releases,...data.releases]}).rows,rows)
})
test('one bad entry does not take the others off the list',async()=>{
  const {rows}=await fixture(game),data=catalog(rows,0)
  for(const bad of [null,{},{...data.releases[0],name:'x/y',info:{...game.info,name:''}}])
    assert.deepEqual(readCatalog({...data,releases:[bad,...data.releases]}),{rows,failed:1})
})
test('a game stays while its site is away, and goes when its maker withdraws it',async()=>{
  const now=Date.UTC(2027,0,1),before=remembered([],await fixture(game),now),names=list=>list.map(r=>r.id)
  assert.deepEqual(names(before),['abc/scout'])
  for(const away of [Error('503'),{...game,digest:'x'},{}]){
    const found=await fixture(away)
    assert.deepEqual(found.missed,['abc/scout'])
    assert.deepEqual(names(remembered(before,found,now+patience-1)),['abc/scout'])
    assert.deepEqual(names(remembered(before,found,now+patience)),[])
  }
  assert.deepEqual(names(remembered(before,await fixture({...game,public:false}),now+1)),[])
  // The fork is gone, or no longer public.
  assert.deepEqual(names(remembered(before,await scan(async()=>[]),now+1)),[])
  const next=remembered(before,await fixture({...game,digest:'d'.repeat(64)}),now+1)
  assert.deepEqual(next.map(r=>[r.digest,r.seen]),[['d'.repeat(64),now+1]])
  assert.deepEqual(restored(JSON.parse(JSON.stringify([...before,{name:'x/y'}]))),before)
})
test('every page of forks is read, and half a list is no list',async()=>{
  const forks=Array.from({length:130},(_,i)=>({...fork,full_name:'abc/g'+i})),load=async url=>{
    const page=/page=(\d+)$/.exec(url)?.[1]
    if(page)return forks.slice((page-1)*100,page*100)
    return {...game,name:new URL(url).pathname.replace('/release.json','').replace('/','abc/')}
  }
  const {rows,missed}=await scan(load)
  assert.deepEqual([rows.length,missed.length],[130,0])
  assert.equal(readCatalog(catalog(rows,130)).rows.length,130)
  await assert.rejects(scan(async url=>{if(url.endsWith('page=2'))throw Error('rate limit');return load(url)}))
})

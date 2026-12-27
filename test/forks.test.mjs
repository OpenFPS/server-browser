import test from 'node:test'
import assert from 'node:assert/strict'
import {scan,catalog,readCatalog} from '../pages/forks.js'
const sha='a'.repeat(40),name='abc/scout'
const fork={full_name:name,fork:true,has_pages:true,default_branch:'main',stargazers_count:3}
function fixture(r,head=sha){
  return scan(async url=>{
    if(url.includes('/forks?'))return [fork,{...fork,private:true},{...fork,archived:true}]
    if(url==='https://abc.github.io/scout/release.json')return r
    assert.equal(url,'https://api.github.com/repos/abc/scout/branches/main')
    return {commit:{sha:head}}
  })
}
const game={public:true,kind:'mod-v1',name,sha,digest:'c'.repeat(64),info:{name:'Gun game',version:'2.0.0',description:'',uses:['weapons']}}
test('a community game is listed under its maker, by the hash of its file',async()=>{
  const {rows}=await fixture(game),[r]=rows
  assert.deepEqual([r.TITLE,r.maker,r.id,r.digest,r.stars],['Gun game','abc','abc/scout',game.digest,3])
  for(const change of [{digest:'x'},{info:{...game.info,uses:['files']}},{info:{...game.info,name:'a\u202e'}},{public:false},{name:'abc/other'},{kind:'html'},{kind:'range-v1'}])
    assert.equal((await fixture({...game,...change})).rows.length,0)
  assert.equal((await fixture(game,'b'.repeat(40))).rows.length,0)
  const data=catalog(rows,0)
  assert.deepEqual(readCatalog(data).rows,rows)
  data.releases[0].info.name=''
  assert.throws(()=>readCatalog(data))
})
test('the shared list drops links, duplicates and drills of an older match host',async()=>{
  const {rows}=await fixture(game),data=catalog(rows,0)
  data.releases[0].url='https://example.org'
  assert.deepEqual(readCatalog(data).rows,rows)
  assert.deepEqual(readCatalog({...data,releases:[{kind:'range-v1',name:'x/y'},...data.releases]}).rows,rows)
  assert.throws(()=>readCatalog({...data,releases:[...data.releases,...data.releases]}))
})

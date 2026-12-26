import assert from 'node:assert/strict'
import {game} from './game/pages/project.js'
import {db} from './database.mjs'
import {init,submit,published,recheck} from './releases.mjs'
const client=await db.connect()
let sha='a'.repeat(40)
const name='owner/fork'
const read=async path=>{
  if(path.includes('/commits/'))return {sha}
  if(path.includes('/contents/mods/quickdraw/config.json?ref='+sha))
    return {type:'file',size:90,encoding:'base64',content:Buffer.from(JSON.stringify({title:'Rush',guns:['scout'],goal:2,seconds:30,radius:20})).toString('base64')}
  if(path.includes('/contents/'))return {type:'file',size:100,encoding:'base64',content:
    Buffer.from('PUBLIC=true\nTYPE=range-v1\nVERSION=1.2.3\nTITLE=Rush\nMAP=yard\nMODE=Race\nDESCRIPTION=First to finish').toString('base64')}
  return {id:42,owner:{id:17},fork:true,full_name:name,default_branch:'main',
    parent:{full_name:game},stargazers_count:3}
}
try {
  await client.query('BEGIN')
  await client.query('CREATE TEMP TABLE releases (LIKE public.releases INCLUDING ALL)')
  await init(client)
  await submit(client,17,name,read)
  assert.equal((await published(client)).length,0)
  await client.query('UPDATE releases SET approved=$1',[sha])
  await recheck(client,read)
  assert.equal((await published(client))[0].sha,sha)
  sha='b'.repeat(40)
  await recheck(client,read)
  assert.equal((await published(client)).length,0)
  await client.query('UPDATE releases SET approved=$1',[sha])
  await recheck(client,()=>{throw Error('unavailable')})
  assert.equal((await published(client)).length,0)
  console.log('Release approval, commit change and failed recheck passed')
}finally{
  await client.query('ROLLBACK')
  client.release()
  await db.end()
}

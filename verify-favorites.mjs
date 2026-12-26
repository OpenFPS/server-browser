// Use a temporary table and simulated OAuth provider. No real GitHub credentials or tokens.
import assert from 'node:assert/strict'
import {db} from './database.mjs'
import {creators} from './creator.mjs'
const client=await db.connect()
const original=globalThis.fetch
const origin='http://127.0.0.1:8088'
process.env.GITHUB_CREDENTIALS_PATH=''
process.env.GITHUB_CLIENT_ID='test'
process.env.GITHUB_CLIENT_SECRET='test'
let owner=101
globalThis.fetch=async url=>{
  if(url==='https://github.com/login/oauth/access_token')return Response.json({access_token:'test'})
  assert.equal(url,'https://api.github.com/user')
  return Response.json({id:owner,login:'test-'+owner})
}
try{
  await client.query('BEGIN')
  await client.query('CREATE TEMP TABLE favorites(owner bigint, listing text, PRIMARY KEY(owner,listing))')
  await client.query('CREATE TEMP TABLE releases(repo bigint, owner bigint, info jsonb, approved text, checked timestamptz)')
  const handler=await creators(client,8088,new Set(['classic','quickdraw']))
  async function call(url,cookie='',method='GET',from=origin){
    const result={}
    const res={writeHead(code,headers){result.code=code;result.cookie=headers['Set-Cookie'].split(';')[0];result.location=headers.Location},end(){}}
    await handler({url,method,headers:{cookie,origin:from}},res,'127.0.0.1',(code,body)=>Object.assign(result,{code,body}))
    return result
  }
  async function signIn(){
    const attempt=await call('/auth/login')
    const state=new URL(attempt.location).searchParams.get('state')
    const done=await call('/auth/callback?code=demo&state='+state,attempt.cookie)
    assert.equal(done.location,'/#creator')
    return done.cookie
  }
  const one=await signIn()
  const save='/auth/favorites/classic/1'
  assert.equal((await call(save,'','POST')).code,403)
  assert.equal((await call(save,one,'POST','http://invalid.example')).code,403)
  for(let n=0;n<2;n++)assert.equal((await call(save,one,'POST')).code,200)
  const two=await signIn()
  assert.deepEqual((await call('/auth/me',two)).body.favorites,['classic'])
  owner++
  assert.deepEqual((await call('/auth/me',await signIn())).body.favorites,[])
  await call('/auth/favorites/classic/0',two,'POST')
  assert.deepEqual((await call('/auth/me',one)).body.favorites,[])
  console.log('Account isolation, guest rejection, duplicate saves and cross-session removal passed')
}finally{
  globalThis.fetch=original
  await client.query('ROLLBACK')
  client.release()
  await db.end()
}

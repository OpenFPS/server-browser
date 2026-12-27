import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {inspect,discover,auth} from '../github.mjs'
import {game} from '../game/pages/project.js'
const name='owner/fork'
const sha='a'.repeat(40)
const repo={id:39,owner:{id:7},fork:true,full_name:name,default_branch:'main',
  parent:{full_name:game},stargazers_count:8}
const manifest='PUBLIC=true\nTYPE=mod-v1'
const mod="export const info={name:'Rush',version:'1.2.3',description:'First to finish'}\nexport const createMode=()=>({})"
function source(raw=manifest,override={},code=mod){
  return async path=>{
    if(path.endsWith('/commits/main'))return {sha}
    if(path==='repos/'+name)return {...repo,...override}
    if(path.includes('/contents/runtime/public/mod.js?ref='+sha))
      return {type:'file',size:code.length,encoding:'base64',content:Buffer.from(code).toString('base64')}
    assert.equal(path,'repos/'+name+'/contents/community.env?ref='+sha)
    return {type:'file',size:raw.length,encoding:'base64',content:Buffer.from(raw).toString('base64')}
  }
}
test('fork discovery and commit-pinned public metadata',async()=>{
  assert.deepEqual(await discover(7,async()=>[repo,{...repo,private:true}]),[{name,stars:8}])
  const info=await inspect(name,7,source())
  assert.equal(info.sha,sha)
  assert.deepEqual([info.title,info.version,info.description],['Rush','1.2.3','First to finish'])
  await assert.rejects(inspect(name,8,source()))
  for(const change of [{parent:null},{private:true},{archived:true},{fork:false}])
    await assert.rejects(inspect(name,7,source(manifest,change)))
  for(const text of [manifest.replace('mod-v1','html'),manifest.replace('true','false'),manifest+'x'.repeat(5000)])
    await assert.rejects(inspect(name,7,source(text)))
  for(const code of ['// nothing',mod.replace('1.2.3','next'),mod+'\nfor(;;);',mod+' '.repeat(262144)])
    await assert.rejects(inspect(name,7,source(manifest,{},code)))
})
test('OAuth binds state to browser, uses PKCE once and drops access token',async()=>{
  let challenge
  const login=auth({id:'client',secret:'secret',origin:'http://127.0.0.1:8088',
    send:async(url,{body})=>{
      assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'),challenge)
      return {access_token:'test'}
    },
    read:async(path,token)=>{assert.equal(token,'test');return {id:7,login:'owner'}}})
  const {nonce,url}=login.begin()
  const params=new URL(url).searchParams
  challenge=params.get('code_challenge')
  const state=params.get('state')
  await assert.rejects(login.finish('other',state,'code'))
  const sid=await login.finish(nonce,state,'code')
  assert.equal(login.user(sid).owner,7)
  assert.equal(login.user(sid).access_token,undefined)
  await assert.rejects(login.finish(nonce,state,'code'))
  await assert.rejects(login.finish(login.begin().nonce,'wrong','code'))
  login.logout(sid)
  assert.equal(login.user(sid),undefined)
})

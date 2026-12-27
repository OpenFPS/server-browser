import {readFileSync} from 'node:fs'
import {kind,mostBytes} from './game/pages/listing.js'
import {sandbox} from './game/runtime/sandbox.mjs'
import {game as base} from './game/pages/project.js'
import {createHash,randomBytes} from 'node:crypto'
import {parseEnv} from 'node:util'

const key=()=>randomBytes(32).toString('base64url')
const digest=value=>createHash('sha256').update(value).digest('base64url')
const validName=name=>/^[a-z\d-]+\/[a-z\d_.-]+$/i.test(name) && !name.endsWith('/..') && !name.endsWith('/.')
async function request(url, options={}) {
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000),...options})
  if (!response.ok) throw Error('GitHub request failed')
  return response.json()
}
export async function api(path,token) {
  const headers={Accept:'application/vnd.github+json','User-Agent':'counter-strike-community'}
  if (token) headers.Authorization='Bearer '+token
  return request('https://api.github.com/'+path,{headers})
}

export async function discover(owner,read=api) {
  const matches=[]
  for(let page=1;page<=5;page++){
    const forks=await read('repos/'+base+'/forks?per_page=100&page='+page)
    for(const f of forks) if(f.owner.id===owner && !f.private && !f.archived && validName(f.full_name))
      matches.push({name:f.full_name,stars:f.stargazers_count})
    if(forks.length<100)break
  }
  return matches
}

export async function inspect(name,owner,read=api) {
  if(!validName(name))throw Error('Invalid name')
  const path='repos/'+name
  const repo=await read(path)
  if(repo.private || repo.disabled || repo.archived || !repo.fork || repo.owner.id!==owner ||
     repo.full_name!==name || repo.parent?.full_name.toLowerCase()!==base.toLowerCase())
    throw Error('Expected an active public fork owned by this creator')
  const {sha}=await read(path+'/commits/'+encodeURIComponent(repo.default_branch))
  if(!/^[a-f0-9]{40}$/.test(sha))throw Error('Invalid commit')
  const file=await read(path+'/contents/community.env?ref='+sha)
  if(file.type!=='file'||file.encoding!=='base64'||file.size>4096||file.content.length>6000)
    throw Error('Invalid manifest')
  const {PUBLIC,TYPE}=parseEnv(Buffer.from(file.content,'base64').toString('utf8'))
  if(TYPE!==kind||PUBLIC!=='true')throw Error('Not published')
  const code=await read(path+'/contents/runtime/public/mod.js?ref='+sha)
  if(code.type!=='file'||code.encoding!=='base64'||code.size>mostBytes||code.content.length>mostBytes*1.5)
    throw Error('Invalid game file')
  // What the game says about itself. Only the sandbox ever runs it.
  const {info}=await sandbox(Buffer.from(code.content,'base64').toString('utf8'),{wasm:readFileSync('game/runtime/public/quickjs.wasm')})
  return {repo:repo.id,name,sha,title:info.name,mode:'Community game',map:'de_dust2',description:info.description||'A game made from Classic Dust2.',version:info.version,stars:repo.stargazers_count}
}

export function auth({id,secret,origin,send=request,read=api}) {
  const pending=new Map(), sessions=new Map()
  const callback=origin+'/auth/callback'
  const enabled=!!(id && secret)
  function prune(){
    for(const store of [pending,sessions])for(const [k,v] of store)if(v.until<Date.now())store.delete(k)
  }
  return {
    enabled,
    begin(){
      prune()
      if(!enabled||pending.size>=100)throw Error('Unavailable')
      const state=key(), verifier=key(), nonce=key()
      pending.set(nonce,{state,verifier,until:Date.now()+600000})
      const params=new URLSearchParams({client_id:id,redirect_uri:callback,state,
        code_challenge:digest(verifier),code_challenge_method:'S256'})
      return {nonce,url:'https://github.com/login/oauth/authorize?'+params}
    },
    async finish(nonce,state,code){
      prune()
      const attempt=pending.get(nonce)
      pending.delete(nonce)
      if(!attempt||state!==attempt.state||!code)throw Error('Invalid login')
      const body=new URLSearchParams({client_id:id,client_secret:secret,redirect_uri:callback,
        code,code_verifier:attempt.verifier})
      const data=await send('https://github.com/login/oauth/access_token',
        {method:'POST',body,headers:{Accept:'application/json'}})
      if(!data.access_token)throw Error('Access denied')
      const {id:owner,login}=await read('user',data.access_token)
      if(!Number.isSafeInteger(owner)||!login)throw Error('Invalid identity')
      const sid=key()
      sessions.set(sid,{owner,login,until:Date.now()+3600000})
      return sid
    },
    user(sid){prune();return sessions.get(sid)},
    logout(sid){sessions.delete(sid)}
  }
}

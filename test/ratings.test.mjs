import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {accountAge,community,credentials,store} from '../community.mjs'
import {poor,ranked,rating,readCommunity,sure} from '../pages/rank.js'
const site='https://openfps.gg',self='https://api.openfps.gg',day=86400000
const sha=t=>createHash('sha256').update(t).digest('base64url')
async function setup(t,{app={id:'client',secret:'hush'}}={}){
  const clock={now:Date.UTC(2027,0,1)},ratings=store(':memory:',()=>clock.now)
  const person={id:7,login:'Player-One',type:'User',created_at:new Date(clock.now-100*day).toISOString()},asked=[]
  const send=async(url,o)=>{
    asked.push([url,o])
    if(url.includes('access_token')){if(o.body.get('code')==='bad')throw Error('GitHub answered 400');return {access_token:'secret-token'}}
    assert.equal(o.headers.Authorization,'Bearer secret-token');return {...person}
  }
  const take=community({ratings,app,site,self,listed:()=>new Set(['maker/gun-game','maker/other','player-one/mine']),send,now:()=>clock.now})
  const server=createServer((req,res)=>{if(!take(req,res)){res.writeHead(418);res.end()}}).listen(0,'127.0.0.1')
  await once(server,'listening');t.after(()=>{server.close();ratings.close()})
  const call=async(path,{method='GET',origin=site,cookie,ip}={})=>{
    const res=await fetch('http://127.0.0.1:'+server.address().port+path,{method,redirect:'manual',headers:{...origin?{origin}:{},...cookie?{cookie}:{},...ip?{'cf-connecting-ip':ip}:{}}})
    const text=await res.text()
    return {status:res.status,headers:res.headers,cookies:res.headers.getSetCookie(),body:text?JSON.parse(text):null}
  }
  const enter=async(over={})=>{
    Object.assign(person,over)
    const start=await call('/v1/community/login',{origin:null}),to=new URL(start.headers.get('location'))
    const attempt=start.cookies[0].split(';')[0]
    const back=await call('/v1/community/callback?'+new URLSearchParams({code:'good',state:to.searchParams.get('state')}),{origin:null,cookie:attempt})
    return {start,to,attempt,back,cookie:back.cookies.find(c=>c.startsWith('__Host-session='))?.split(';')[0]}
  }
  return {clock,ratings,call,enter,asked,person}
}
const rate=q=>'/v1/community/rate?'+new URLSearchParams(q)
test('signing in is tied to one browser, asks for nothing, and keeps no key to the account',async t=>{
  const {call,enter,asked,ratings}=await setup(t)
  const {to,attempt,back,cookie}=await enter()
  assert.equal(to.origin+to.pathname,'https://github.com/login/oauth/authorize');assert.equal(to.searchParams.get('scope'),null)
  const proof=attempt.split('=')[1];assert.equal(to.searchParams.get('code_challenge'),sha(proof));assert(!to.href.includes(proof)&&!to.href.includes('hush'))
  assert.equal(asked[0][1].body.get('code_verifier'),proof)
  assert.equal(back.headers.get('location'),site+'/?signin=done')
  const set=back.cookies.find(c=>c.includes('session'));for(const part of ['HttpOnly','Secure','SameSite=Strict','Path=/'])assert(set.includes(part),part)
  const me=await call('/v1/community',{cookie});assert.equal(me.body.login,'Player-One');assert(!JSON.stringify(me.body).includes('secret'))
  assert.equal(ratings.who('x'.repeat(43)),undefined)
  // Somebody else's browser, a made-up state, no code, a refusal by GitHub.
  const state=to.searchParams.get('state')
  for(const [q,c] of [[{code:'good',state},null],[{code:'good',state},'__Host-attempt='+'a'.repeat(43)],[{code:'good',state:'x'},attempt],[{state},attempt],[{code:'bad',state},attempt]]){
    const r=await call('/v1/community/callback?'+new URLSearchParams(q),{origin:null,cookie:c})
    assert.equal(r.headers.get('location'),site+'/?signin=failed');assert(!r.cookies.some(x=>x.startsWith('__Host-session=')))
  }
  await call('/v1/community/logout',{method:'POST',cookie});assert.equal((await call('/v1/community',{cookie})).body.login,undefined)
})
test('new accounts and organizations get no vote',async t=>{
  const {enter,clock}=await setup(t)
  assert.equal((await enter({created_at:new Date(clock.now-accountAge+1000).toISOString()})).back.headers.get('location'),site+'/?signin=new')
  assert.equal((await enter({created_at:'nonsense'})).cookie,undefined)
  assert.equal((await enter({created_at:new Date(0).toISOString(),type:'Organization'})).cookie,undefined)
})
test('one vote each, only from the site, for listed games, never for your own',async t=>{
  const {call,enter,ratings}=await setup(t),{cookie}=await enter(),post=(q,o)=>call(rate(q),{method:'POST',cookie,...o}),game='maker/gun-game'
  for(let k=0;k<3;k++)assert.equal((await post({game,vote:1})).body.games[game].up,1)
  const flip=await post({game,vote:-1});assert.deepEqual([flip.body.games[game].up,flip.body.games[game].down],[0,1]);assert.deepEqual(flip.body.mine[game],{vote:-1,star:0})
  assert.equal((await post({game,star:1})).body.games[game].stars,1)
  await post({game,star:0});assert.deepEqual((await post({game,vote:0})).body.games,{})
  for(const [q,o,code] of [[{game,vote:1},{cookie:null},401],[{game,vote:1},{origin:'https://evil.example'},403],[{game,vote:1},{origin:null},404],[{game,vote:1},{method:'GET'},404],
    [{game,vote:2},{},400],[{game,vote:1,star:1},{},400],[{game},{},400],[{game:'nobody/nothing',vote:1},{},404],[{game:'player-one/mine',vote:1},{},403]])
    assert.equal((await post(q,o)).status,code,JSON.stringify([q,o]))
  assert.deepEqual(ratings.totals(),{})
  assert.equal((await call('/v1/community',{origin:'https://evil.example'})).status,403)
  const open=await call('/v1/community',{cookie});assert.equal(open.headers.get('access-control-allow-origin'),site)
})
test('one visitor cannot flood it, and others are not held up',async t=>{
  const {call,enter,clock}=await setup(t),{cookie}=await enter(),game='maker/gun-game',o={method:'POST',cookie,ip:'203.0.113.5'}
  for(let k=0;k<60;k++)assert.equal((await call(rate({game,vote:k%2}),o)).status,200)
  assert.equal((await call(rate({game,vote:1}),o)).status,429)
  assert.equal((await call(rate({game,vote:1}),{...o,ip:'203.0.113.6'})).status,200)
  clock.now+=61000;assert.equal((await call(rate({game,vote:1}),o)).status,200)
  for(let k=0;k<20;k++)await call('/v1/community/login',{origin:null,ip:'203.0.113.7'})
  assert.equal((await call('/v1/community/login',{origin:null,ip:'203.0.113.7'})).headers.get('location'),site+'/?signin=busy')
})
test('a week later votes still count, but not for the week',async t=>{
  const {ratings,clock,call,enter}=await setup(t),{cookie}=await enter(),g='maker/other'
  ratings.rate(1,g,{vote:1});clock.now+=6*day;ratings.rate(1,g,{vote:1});ratings.rate(2,g,{vote:-1});clock.now+=2*day
  assert.deepEqual(ratings.totals()[g],{up:1,down:1,stars:0,weekUp:0,weekDown:1})
  clock.now+=23*day;assert.equal((await call('/v1/community',{cookie})).body.login,undefined)
})
test('a removed game can no longer be rated, until it is restored',async t=>{
  const {ratings,call,enter}=await setup(t),{cookie}=await enter(),game='maker/gun-game',o={method:'POST',cookie}
  ratings.remove(game,'Flashing pictures');assert.deepEqual((await call('/v1/community')).body.removed,[game])
  assert.equal((await call(rate({game,vote:1}),o)).status,404)
  assert(ratings.restore(game));assert.equal((await call(rate({game,vote:1}),o)).status,200)
  assert.throws(()=>ratings.remove('nonsense','x'))
})
test('without a GitHub app there is nothing to sign in to',async t=>{
  const {call}=await setup(t,{app:null})
  assert.equal((await call('/v1/community')).body.signIn,false);assert.equal((await call('/v1/community/login',{origin:null})).status,404)
  assert.equal((await call('/v1/rooms')).status,418)
  assert.equal(credentials({}),null);assert.throws(()=>credentials({GITHUB_CLIENT_ID:'x'}))
})
test('the lists rank by what enough people think',()=>{
  const g=(up,down,stars=0,weekUp=up,weekDown=down)=>({up,down,stars,weekUp,weekDown})
  const all={'a/lucky':g(1,0),'a/loved':g(95,5,3),'a/mixed':g(60,40,9),'a/old':g(500,0,50,0,0),'a/none':g(0,0)}
  const rows=[...Object.keys(all).map(id=>({id,maker:'a'})),{id:'classic'}],games=readCommunity({version:1,games:all,removed:[]}).games,ids=n=>ranked(rows,games,n).map(r=>r.id)
  assert.deepEqual(ids('week'),['a/loved','a/mixed','a/lucky']);assert.deepEqual(ids('stars'),['a/old','a/mixed','a/loved'])
  assert(sure(95,5)>sure(1,0));assert.equal(sure(0,0),0)
  assert(poor(g(49,51)));for(const ok of [undefined,g(49,50),g(50,50),g(0,99)])assert(!poor(ok))
  assert.equal(rating(g(95,5,3)),'95% of 100 votes · ★ 3');assert.equal(rating(undefined),'No votes yet')
  for(const bad of [null,{version:2},{version:1,games:{a:{up:-1}},removed:[]},{version:1,games:{},removed:0}])assert.throws(()=>readCommunity(bad))
})
test('the list of games outlives a restart of the match host',()=>{
  const db=store()
  assert.deepEqual(db.listed(),{games:[],at:0})
  db.list([{name:'a/b'}],5);db.list([{name:'c/d'}],7)
  assert.deepEqual(db.listed(),{games:[{name:'c/d'}],at:7})
  db.close()
})

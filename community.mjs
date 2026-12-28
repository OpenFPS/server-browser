// Votes, stars and removals for community games, on the match host. People sign in with GitHub, so that
// each has one vote. Kept about them: the number of their account, its name, and what they rated.
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {visitor} from './game/runtime/visitor.mjs'
const day=86400000,week=7*day,signedIn=30*day
// Accounts made on the spot do not count.
export const accountAge=14*day
const digest=(text,as='base64url')=>createHash('sha256').update(text).digest(as)
const token=/^[\w-]{43}$/,gameId=/^[a-z0-9-]{1,39}\/[a-z0-9._-]{1,100}$/
export function store(file=':memory:',now=Date.now){
  const db=new DatabaseSync(file)
  db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS ratings(game TEXT NOT NULL,user INTEGER NOT NULL,vote INTEGER NOT NULL,voted INTEGER NOT NULL,
      star INTEGER NOT NULL,PRIMARY KEY(user,game)) STRICT;
    CREATE TABLE IF NOT EXISTS sessions(key TEXT PRIMARY KEY,user INTEGER NOT NULL,login TEXT NOT NULL,until INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS removed(game TEXT PRIMARY KEY,reason TEXT NOT NULL,at INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS listed(one INTEGER PRIMARY KEY CHECK(one=1),games TEXT NOT NULL,at INTEGER NOT NULL) STRICT`)
  const q=Object.fromEntries(Object.entries({
    one:'SELECT vote,voted,star FROM ratings WHERE user=? AND game=?',
    put:`INSERT INTO ratings(user,game,vote,voted,star) VALUES(?,?,?,?,?)
      ON CONFLICT(user,game) DO UPDATE SET vote=excluded.vote,voted=excluded.voted,star=excluded.star`,
    drop:'DELETE FROM ratings WHERE user=? AND game=?',
    mine:'SELECT game,vote,star FROM ratings WHERE user=?',
    totals:`SELECT game,sum(vote=1) up,sum(vote=-1) down,sum(star) stars,
      sum(vote=1 AND voted>?1) weekUp,sum(vote=-1 AND voted>?1) weekDown FROM ratings GROUP BY game`,
    enter:'INSERT INTO sessions VALUES(?,?,?,?)',who:'SELECT user,login FROM sessions WHERE key=? AND until>?',
    leave:'DELETE FROM sessions WHERE key=?',expire:'DELETE FROM sessions WHERE until<=?',
    removed:'SELECT game,reason FROM removed ORDER BY game',remove:'INSERT OR REPLACE INTO removed VALUES(?,?,?)',restore:'DELETE FROM removed WHERE game=?',
    listed:'SELECT games,at FROM listed',list:'INSERT OR REPLACE INTO listed VALUES(1,?,?)'
  }).map(([k,sql])=>[k,db.prepare(sql)]))
  return {
    rate(user,game,{vote,star}){
      const old=q.one.get(user,game)??{vote:0,voted:0,star:0}
      const next={vote:vote??old.vote,star:star??old.star}
      if(!next.vote&&!next.star)return void q.drop.run(user,game)
      // The week counts from when somebody made up their mind, not from their last click.
      q.put.run(user,game,next.vote,next.vote===old.vote?old.voted:now(),next.star)
    },
    totals:()=>Object.fromEntries(q.totals.all(now()-week).map(({game,...n})=>[game,n])),
    mine:user=>Object.fromEntries(q.mine.all(user).map(({game,vote,star})=>[game,{vote,star}])),
    // Only a digest is kept, so the file alone does not let anybody in.
    enter({id,login}){const key=randomBytes(32).toString('base64url');q.expire.run(now());q.enter.run(digest(key),id,login,now()+signedIn);return key},
    who:key=>token.test(key??'')?q.who.get(digest(key),now()):undefined,
    leave:key=>{if(token.test(key??''))q.leave.run(digest(key))},
    removed:()=>q.removed.all().map(r=>({...r})),
    remove:(game,reason)=>{if(!gameId.test(game))throw Error('Expected owner/repository in lower case');q.remove.run(game,reason,now())},
    restore:game=>q.restore.run(game).changes>0,
    // The last good list of games, so that a restart does not empty it.
    listed(){const r=q.listed.get();return r?{games:JSON.parse(r.games),at:r.at}:{games:[],at:0}},
    list:(games,at)=>void q.list.run(JSON.stringify(games),at),
    close:()=>db.close()
  }
}
// The pair from GitHub, or nothing: then the page offers no votes.
export function credentials(env=process.env){
  const file=env.GITHUB_CREDENTIALS_PATH
  const [id,secret]=file?readFileSync(file,'utf8').split(/\r?\n/).map(s=>s.trim()):[env.GITHUB_CLIENT_ID,env.GITHUB_CLIENT_SECRET]
  if(!!id!==!!secret)throw Error('Set both the GitHub client ID and its secret')
  return id?{id,secret}:null
}
async function ask(url,options){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000),...options})
  if(!res.ok)throw Error('GitHub answered '+res.status)
  return res.json()
}
const root='/v1/community'
// `site` may call, `self` is this service as browsers see it, and `listed()` the games that may be rated.
// Gives back a handler that says whether the request was for it.
export function community({ratings,app,site,self,listed,send=ask,now=Date.now,github='https://github.com'}){
  const secure=self.startsWith('https:'),mark=secure?'__Host-':'',attempt=mark+'attempt',session=mark+'session'
  const cookie=(name,value,age,same)=>`${name}=${value}; HttpOnly; Path=/; SameSite=${same}; Max-Age=${age}${secure?'; Secure':''}`
  const read=(req,name)=>req.headers.cookie?.split(/; */).find(c=>c.startsWith(name+'='))?.slice(name.length+1)
  function limit(most,span){
    let from=0
    const seen=new Map()
    return who=>{
      if(now()-from>span){seen.clear();from=now()}
      seen.set(who,(seen.get(who)||0)+1)
      return seen.get(who)<=most
    }
  }
  const mayEnter=limit(20,10*60000),mayRate=limit(60,60000)
  let totals,counted=-Infinity
  function state(user){
    if(now()-counted>5000){totals=ratings.totals();counted=now()}
    return {version:1,signIn:!!app,login:user?.login,games:totals,mine:user?ratings.mine(user.user):undefined,removed:ratings.removed().map(r=>r.game)}
  }
  async function handle(req,res,url){
    const who=visitor(req)??'local',path=url.pathname.slice(root.length)
    const reply=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(body))}
    const go=(to,...cookies)=>{res.writeHead(303,{Location:to,'Set-Cookie':cookies,'Referrer-Policy':'no-referrer'});res.end()}
    res.setHeader('Cache-Control','no-store')
    // Signing in: GitHub sends people back here, so these two are visits and not calls from the page.
    if(req.method==='GET'&&app&&(path==='/login'||path==='/callback')){
      if(!mayEnter(who))return go(site+'/?signin=busy')
      if(path==='/login'){
        // Everything needed for the way back is in this browser's cookie, so nothing here can fill up.
        const proof=randomBytes(32).toString('base64url')
        return go(github+'/login/oauth/authorize?'+new URLSearchParams({client_id:app.id,redirect_uri:self+root+'/callback',
          state:digest('state'+proof),code_challenge:digest(proof),code_challenge_method:'S256'}),cookie(attempt,proof,600,'Lax'))
      }
      const over=cookie(attempt,'',0,'Lax')
      try{
        const proof=read(req,attempt),code=url.searchParams.get('code')
        if(!token.test(proof??'')||url.searchParams.get('state')!==digest('state'+proof)||!code||code.length>200)throw Error('Not started here')
        const {access_token}=await send('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json'},
          body:new URLSearchParams({client_id:app.id,client_secret:app.secret,redirect_uri:self+root+'/callback',code,code_verifier:proof})})
        if(typeof access_token!=='string')throw Error('No access')
        // Asked for once. The key to the account is not kept.
        const {id,login,created_at,type}=await send('https://api.github.com/user',{headers:{Accept:'application/vnd.github+json','User-Agent':'node',Authorization:'Bearer '+access_token}})
        if(!Number.isSafeInteger(id)||id<1||!/^[a-z\d-]{1,39}$/i.test(login)||type!=='User')throw Error('Not a person')
        if(!(now()-Date.parse(created_at)>=accountAge))return go(site+'/?signin=new',over)
        return go(site+'/?signin=done',over,cookie(session,ratings.enter({id,login}),signedIn/1000,'Strict'))
      }catch{return go(site+'/?signin=failed',over)}
    }
    if(req.headers.origin&&req.headers.origin!==site)return reply(403,{error:'Wrong site'})
    res.setHeader('Access-Control-Allow-Origin',site);res.setHeader('Access-Control-Allow-Credentials','true');res.setHeader('Vary','Origin')
    const key=read(req,session),user=ratings.who(key)
    if(req.method==='GET'&&!path)return reply(200,state(user))
    // Browsers always say where a POST comes from.
    if(req.method!=='POST'||req.headers.origin!==site)return reply(404,{error:'Not found'})
    if(path==='/logout'){ratings.leave(key);res.setHeader('Set-Cookie',cookie(session,'',0,'Strict'));return reply(200,state())}
    if(path!=='/rate')return reply(404,{error:'Not found'})
    if(!mayRate(who))return reply(429,{error:'Too many at once. Try again in a minute.'})
    if(!user)return reply(401,{error:'Sign in first'})
    const game=url.searchParams.get('game'),vote=url.searchParams.get('vote'),star=url.searchParams.get('star')
    if((vote===null)===(star===null)||vote!==null&&!['-1','0','1'].includes(vote)||star!==null&&!['0','1'].includes(star))return reply(400,{error:'Bad vote'})
    if(!listed().has(game)||ratings.removed().some(r=>r.game===game))return reply(404,{error:'This game is not listed any more.'})
    if(game.split('/')[0]===user.login.toLowerCase())return reply(403,{error:'You cannot rate your own game.'})
    ratings.rate(user.user,game,vote!==null?{vote:+vote}:{star:+star})
    counted=-Infinity
    reply(200,state(user))
  }
  return (req,res)=>{
    const url=new URL(req.url,self)
    if(url.pathname!==root&&!url.pathname.startsWith(root+'/'))return false
    handle(req,res,url).catch(error=>{console.error('Community:',error.message);if(!res.headersSent)res.writeHead(500);res.end()})
    return true
  }
}

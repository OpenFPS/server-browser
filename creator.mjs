import {readFileSync} from 'node:fs'
import {auth,discover} from './github.mjs'
import {init,published,recheck,submit} from './releases.mjs'

export async function creators(db,port,ids) {
  const origin='http://127.0.0.1:'+port
  const file=process.env.GITHUB_CREDENTIALS_PATH
  const [id,secret]=file?readFileSync(file,'utf8').split(/\r?\n/).map(s=>s.trim()):
    [process.env.GITHUB_CLIENT_ID,process.env.GITHUB_CLIENT_SECRET]
  if(file&&(!id||!secret))throw Error('Expected client ID and secret in the credentials file')
  const session=auth({origin,id,secret})
  await init(db)
  await db.query(`CREATE TABLE IF NOT EXISTS favorites(
    owner bigint NOT NULL, listing text NOT NULL, PRIMARY KEY(owner,listing))`)
  async function poll(){
    try{await recheck(db)}catch{console.error('Release refresh failed')}
    setTimeout(poll,15*60*1000).unref()
  }
  void poll()
  return async(req,res,host,reply)=>{
    if(req.url==='/api/releases' && req.method==='GET')return reply(200,await published(db))
    if(host!=='127.0.0.1')return reply(403)
    const url=new URL(req.url,origin)
    const cookie=name=>req.headers.cookie?.split(/; */).find(c=>c.startsWith(name+'='))?.split('=')[1]
    const sid=cookie('ccCreator'),user=session.user(sid)
    const redirect=(location,name,value,age)=>{
      res.writeHead(303,{'Cache-Control':'no-store',Location:location,
        'Set-Cookie':name+'='+value+'; HttpOnly; Path=/auth; SameSite=Lax; Max-Age='+age})
      res.end()
    }
    if(req.method==='GET'){
      if(url.pathname==='/auth/me'){
        const favorites=user?(await db.query('SELECT listing FROM favorites WHERE owner=$1',[user.owner])).rows.map(r=>r.listing):undefined
        return reply(200,{enabled:session.enabled,login:user?.login,favorites})
      }
      if(url.pathname==='/auth/login' && session.enabled){
        const {url:to,nonce}=session.begin()
        return redirect(to,'ccAttempt',nonce,600)
      }
      if(url.pathname==='/auth/callback' && session.enabled){
        try{
          const id=await session.finish(cookie('ccAttempt'),url.searchParams.get('state'),url.searchParams.get('code'))
          console.log('GitHub creator sign-in completed')
          return redirect('/#creator','ccCreator',id,3600)
        }catch{console.warn('GitHub creator sign-in failed');return redirect('/#denied','ccAttempt','',0)}
      }
      if(url.pathname==='/auth/forks' && user){
        const forks=await discover(user.owner)
        const {rows}=await db.query('SELECT info,approved FROM releases WHERE owner=$1',[user.owner])
        return reply(200,forks.map(f=>{
          const row=rows.find(r=>r.info.name===f.name)
          return {...f,sha:row?.info.sha,approved:!!row?.approved}
        }))
      }
    }
    if(req.method==='POST' && req.headers.origin===origin && user){
      const star=url.pathname.match(/^\/auth\/favorites\/([a-z0-9-]+)\/([01])$/)
      if(star){
        if(!ids.has(star[1]))return reply(404)
        await db.query(star[2]==='1'?'INSERT INTO favorites VALUES ($1,$2) ON CONFLICT DO NOTHING':
          'DELETE FROM favorites WHERE owner=$1 AND listing=$2',[user.owner,star[1]])
        return reply(200)
      }
      if(url.pathname==='/auth/logout'){
        session.logout(sid)
        return redirect('/','ccCreator','',0)
      }
      const name=url.searchParams.get('name')
      if(url.pathname==='/auth/submit' && name){
        try{return reply(200,await submit(db,user.owner,name))}
        catch{return reply(422)}
      }
      if(url.pathname==='/auth/withdraw' && name){
        await db.query("DELETE FROM releases WHERE owner=$1 AND info->>'name'=$2",[user.owner,name])
        return reply(200)
      }
    }
    reply(403)
  }
}

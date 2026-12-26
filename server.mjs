import http from 'node:http'
import {randomUUID} from 'node:crypto'
import {readFileSync,existsSync} from 'node:fs'
import {db} from './database.mjs'
import {creators} from './creator.mjs'
import {catalog,probe} from './catalog.mjs'
import {names} from './pages/html.mjs'

const port = Number(process.env.PORT || 8088)
const hosts = ['127.0.0.1']
const lan = process.env.LAN_IP
if (lan) {
  if (!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(lan)) throw Error('Expected a private LAN address')
  hosts.push(lan)
}
const entries = catalog()
const creator=await creators(db,port,new Set(entries.map(e=>e.id)))
await db.query(`CREATE TABLE IF NOT EXISTS votes (
  listing text NOT NULL, guest uuid NOT NULL, value smallint NOT NULL CHECK(value IN (-1,1)),
  PRIMARY KEY(listing,guest))`)

const files = new Map()
for (const name of ['index.html','style.css','app.js','creator.js',...entries.map(e=>e.cover)]) {
  const type = {html:'text/html',css:'text/css',js:'text/javascript',png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[name.split('.').pop()]
  if (existsSync('public/'+name)) files.set('/'+name,{type,data:type==='text/html'?names(readFileSync('public/'+name)):readFileSync('public/'+name)})
}
files.get('/style.css').data=Buffer.concat([files.get('/style.css').data,readFileSync('game/runtime/public/classic.css')])
if (!files.has('/local-classic.png') && existsSync('game/docs/screenshots/classic-team4.jpg')) {
  files.set('/local-classic.png',{type:'image/jpeg',data:readFileSync('game/docs/screenshots/classic-team4.jpg')})
}
if (!files.has('/local-quickdraw.jpg') && existsSync('game/docs/screenshots/quickdraw.jpg')) {
  files.set('/local-quickdraw.jpg',{type:'image/jpeg',data:readFileSync('game/docs/screenshots/quickdraw.jpg')})
}
let rooms = []
async function refresh() {
  const next = await Promise.all(entries.map(async e => ({
    ...e,cover:files.has('/'+e.cover)?'/'+e.cover:null,status:await probe(e.port)
  })))
  rooms = next.filter(e=>!e.status?.hidden && (!e.hideOffline || e.status))
  setTimeout(refresh,3000).unref()
}
await refresh()

async function handle(req,res,host) {
  const reply = (code,body={}) => {
    res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'})
    res.end(JSON.stringify(body))
  }
  res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'")
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  const origin = 'http://'+host+':'+port
  if (host==='127.0.0.1' && req.headers.host==='localhost:'+port && req.url==='/') {
    res.writeHead(302,{Location:origin+'/'})
    return res.end()
  }
  if ('http://'+req.headers.host !== origin) return reply(403)
  const path = req.url==='/'?'/index.html':req.url
  if(path.startsWith('/auth/')||path==='/api/releases')return creator(req,res,host,reply)
  const file = files.get(path)
  if (req.method==='GET' && file) {
    res.writeHead(200,{'Content-Type':file.type,'Cache-Control':'no-cache'})
    return res.end(file.data)
  }
  const guest = req.headers.cookie?.match(/(?:^|; *)ccGuest=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:;|$)/)?.[1]
  if (req.method==='GET' && path==='/api/rooms') {
    if (!guest) res.setHeader('Set-Cookie','ccGuest='+randomUUID()+'; Path=/api; HttpOnly; SameSite=Strict; Max-Age=31536000')
    const {rows} = await db.query(`SELECT listing,sum(value)::int AS score,
      max(value) FILTER (WHERE guest=$1) AS mine FROM votes GROUP BY listing`,[guest||null])
    return reply(200,rooms.map(r=>{
      const result = rows.find(v=>v.listing===r.id)
      return {...r,score:result?.score||0,mine:result?.mine||0}
    }))
  }
  const vote = path.match(/^\/api\/rooms\/([a-z0-9-]+)\/vote\/(-1|0|1)$/)
  if (req.method==='POST' && vote) {
    if (!guest || req.headers.origin!==origin) return reply(403)
    if (!rooms.some(r=>r.id===vote[1])) return reply(404)
    const args = [vote[1],guest]
    if (vote[2]==='0') await db.query('DELETE FROM votes WHERE listing=$1 AND guest=$2',args)
    else await db.query(`INSERT INTO votes VALUES ($1,$2,$3)
      ON CONFLICT (listing,guest) DO UPDATE SET value=EXCLUDED.value`,[...args,vote[2]])
    return reply(200)
  }
  reply(404)
}

for (const host of hosts) {
  http.createServer((req,res)=>handle(req,res,host).catch(error=>{
    console.error(error.message)
    res.writeHead(503)
    res.end()
  })).listen(port,host,()=>console.log('http://'+host+':'+port+'/'))
}

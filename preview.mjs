// Public preview has no database credentials, gameplay listener or write routes.
import http from 'node:http'
import {readFileSync} from 'node:fs'
import {names} from './pages/html.mjs'
const files=new Map([
  ['/', ['text/html',names(readFileSync('public/preview.html'))]],
  ['/style.css',['text/css',Buffer.concat([readFileSync('public/style.css'),readFileSync('game/runtime/public/classic.css')])]],
  ['/creator.js',['text/javascript',readFileSync('public/creator.js')]]
])
let releases='[]'
async function refresh(){
  try {
    const r=await fetch('http://127.0.0.1:8088/api/releases',{redirect:'error',signal:AbortSignal.timeout(2500)})
    if(!r.ok)throw Error()
    releases=JSON.stringify(await r.json())
  }catch{releases='[]'}
  setTimeout(refresh,30000).unref()
}
await refresh()
http.createServer((req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'")
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cache-Control','no-store')
  const file=req.url==='/api/releases'?['application/json',releases]:files.get(req.url)
  if(!file || req.method!=='GET'||req.headers.host!=='127.0.0.1:8090'){
    res.writeHead(404)
    return res.end()
  }
  res.writeHead(200,{'Content-Type':file[0]+'; charset=utf-8'})
  res.end(file[1])
}).listen(8090,'127.0.0.1',()=>console.log('Public preview on http://127.0.0.1:8090/'))

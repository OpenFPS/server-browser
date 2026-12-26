// Local test server. Expose only files in the generated Pages artifact.
import {createServer} from 'node:http'
import {createReadStream,readdirSync,readFileSync} from 'node:fs'
const types={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',wasm:'application/wasm',png:'image/png',jpg:'image/jpeg',wav:'audio/wav',mp3:'audio/mpeg',ttf:'font/ttf',otf:'font/otf'}
export function preview(){
  const root=readFileSync('dist/current','utf8').trim()
  const release=root+'/r/'+JSON.parse(readFileSync(root+'/releases.json'))[0].id
  if(!/^dist\/site-[a-zA-Z0-9]+$/.test(root)||!readFileSync(release+'/deployment.js','utf8').includes('"local"'))throw Error('Run npm run build:live first')
  const paths=new Set(readdirSync(root,{recursive:true,withFileTypes:true})
    .filter(entry=>entry.isFile()).map(entry=>entry.parentPath.slice(root.length)+'/'+entry.name))
  const server=createServer((req,res)=>{
    let path=req.url.split('?')[0]
    if(path.endsWith('/'))path+='index.html'
    if(req.headers.host!=='127.0.0.1:8091'||req.method!=='GET'||!paths.has(path)){
      res.writeHead(404);return res.end()
    }
    res.setHeader('Cache-Control','no-cache')
    res.setHeader('Content-Type',types[path.split('.').pop()]||'application/octet-stream')
    const stream=createReadStream(root+path)
    stream.on('error',()=>res.destroy())
    res.on('close',()=>stream.destroy())
    stream.pipe(res)
  })
  server.listen(8091,'127.0.0.1',()=>console.log('Play at http://127.0.0.1:8091/'))
  return server
}

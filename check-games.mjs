// Before a new version of the game goes out: does every game on the list still play on it? Each is fetched like a
// player's browser would, checked against its hash, and played by bots in the sandbox (game/sdk/play.mjs). One that
// fails is played on the version that is online now too. Only a game that this release would break stops it.
//   npm run test:games              ACCEPT_BROKEN=owner/game,owner/other lets a release through anyway.
import {execFile,execFileSync} from 'node:child_process'
import {promisify} from 'node:util'
import {cpSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {availableParallelism,tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {scan,readCatalog} from './pages/forks.js'
import {fetchMod} from './game/pages/listing.js'
import {fetchBytes} from './game/pages/policy.js'
const run=promisify(execFile),here=resolve(import.meta.dirname,'game'),online='https://openfps.gg/',host='https://api.openfps.gg/v1/rooms?catalog=1'
const read=async url=>JSON.parse(new TextDecoder().decode(await fetchBytes(url,2097152)))
const warn=text=>console.log(process.env.GITHUB_ACTIONS?'::warning::'+text:'Warning: '+text)
// The outcome of playing it: what went wrong, or nothing. The process gets none of our environment.
export async function outcome(engine,file,timeout=240000){
  let r
  try{r=JSON.parse((await run(process.execPath,['--max-old-space-size=1500',join(engine,'sdk/play.mjs'),file],{timeout,env:{PATH:process.env.PATH},maxBuffer:4194304})).stdout)}
  catch(e){return e.killed?'took too long':'stopped: '+String(e.stderr||e.message).trim().split('\n').pop().slice(0,200)}
  return r.error||(r.trapped.length?r.trapped.length+' places to appear one cannot walk away from, such as '+r.trapped[0]:'')
}
// Which of these games fail here but not on the version online now. `before` makes that version ready, if it is needed.
export async function broken(games,before,play=outcome){
  const left=[...games],out=[]
  let older
  await Promise.all(Array.from({length:Math.min(4,availableParallelism())},async()=>{
    for(let g;g=left.shift();){
      const now=await play(here,g.file)
      if(!now){console.log('ok   '+g.name);continue}
      const engine=await (older??=before())
      const was=engine?await play(engine,g.file):null
      if(was)warn(g.name+' does not play on the version online either: '+was)
      else out.push({name:g.name,why:now})
    }
  }))
  return out
}
if(process.argv[1]===import.meta.filename){
  const work=mkdtempSync(join(tmpdir(),'games-')),tree=join(work,'engine')
  try{
    let rows
    try{rows=readCatalog(await read(host)).rows}
    catch{try{({rows}=await scan())}catch{warn('No list of games to be had. None was tried.');rows=[]}}
    const games=[]
    for(const [i,r] of rows.entries())try{
      const file=join(work,i+'.mjs')
      writeFileSync(file,await fetchMod(r));games.push({name:r.name,file})
    }catch(e){warn(r.name+' could not be fetched: '+e.message)}
    const git=(...args)=>execFileSync('git',['-C',here,...args],{stdio:'pipe'})
    const bad=await broken(games,async()=>{
      try{
        const {game}=await read(online+'directory.json'),{sha}=game
        if(!/^[0-9a-f]{40}$/.test(sha))throw Error('No version')
        git('fetch','--quiet','--depth=1','origin',sha);git('worktree','add','--quiet','--detach',tree,sha)
        symlinkSync(join(here,'runtime/node_modules'),join(tree,'runtime/node_modules'))
        cpSync(join(here,'sdk/play.mjs'),join(tree,'sdk/play.mjs'))
        return tree
      }catch(e){warn('The version online could not be fetched to compare with: '+String(e.message).slice(0,200));return null}
    })
    const fine=new Set((process.env.ACCEPT_BROKEN||'').toLowerCase().split(/[\s,]+/))
    for(const {name,why} of bad){
      if(fine.has(name.toLowerCase()))warn(name+' breaks, which was accepted: '+why)
      else{console.error((process.env.GITHUB_ACTIONS?'::error::':'')+name+' plays online now and would break: '+why);process.exitCode=1}
    }
    console.log(games.length+' listed games played, '+bad.length+' would break')
  }finally{
    try{execFileSync('git',['-C',here,'worktree','remove','--force',tree],{stdio:'ignore'})}catch{}
    rmSync(work,{recursive:true,force:true})
  }
}

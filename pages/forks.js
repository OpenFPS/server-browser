import {project,pin,fetchBytes} from '../game/pages/policy.js'
import {kind,listing} from '../game/pages/listing.js'
import {game as base} from '../game/pages/project.js'
const api='https://api.github.com/repos/'
async function read(url,max){
  return JSON.parse(new TextDecoder().decode(await fetchBytes(url,max,5500)))
}
// A game that runs in the sandbox. Many may share a name, so its maker always goes with it.
export function modListing(record){
  const l=listing(record),{name,version,description,cover}=l.info
  return {...l,id:l.name.toLowerCase(),maker:l.name.split('/')[0],cover:cover?'cover-'+cover:'classic-ak47',
    TITLE:name,MODE:'Community game',MAP:'de_dust2',DESCRIPTION:description||'A game made from Classic Dust2.',VERSION:version}
}
const rank=(a,b)=>b.stars-a.stars||a.name.localeCompare(b.name)
export const most=500
// All games whose site answers with a valid release. A game is listed for what it is: a file with a hash that asks for
// a version of the API. How old the fork's copy of our engine is does not matter, since it is never run.
// `missed` are forks whose site gave no valid release this time. That may be a deployment under way.
export async function scan(load=read){
  const candidates=[]
  for(let page=1;page<=most/100;page++){
    const list=await load(api+base+'/forks?sort=newest&per_page=100&page='+page,2*1024*1024)
    if(!Array.isArray(list))throw Error('Fork list unavailable')
    candidates.push(...list.filter(f=>f.fork&&f.has_pages&&!f.private&&!f.archived&&!f.disabled))
    if(list.length<100)break
  }
  const rows=[],missed=[]
  async function inspect(){
    while(candidates.length){
      const fork=candidates.shift(),name=String(fork.full_name)
      try{
        const record=await load(project(name)+'release.json',16384)
        // Its maker took it off the list.
        if(record?.public===false)continue
        if(record.name!==name)throw Error()
        rows.push({...modListing(record),stars:Number.isSafeInteger(fork.stargazers_count)?fork.stargazers_count:0})
      }catch{missed.push(name.toLowerCase())}
    }
  }
  await Promise.all(Array.from({length:5},inspect))
  return {rows:rows.sort(rank),missed}
}
// A game that was fine before stays for a week when its site does not answer or answers nonsense. One that its maker
// withdrew, or whose fork is gone, is in neither list and goes at once.
export const patience=7*86400000
export function remembered(before,{rows,missed},now=Date.now()){
  const lost=new Set(missed),found=new Set(rows.map(r=>r.id))
  return [...rows.map(r=>({...r,seen:now})),
    ...before.filter(r=>lost.has(r.id)&&!found.has(r.id)&&now-r.seen<patience)].sort(rank).slice(0,most)
}

// The list as it was saved, without anything that is no longer valid.
export const restored=saved=>saved.flatMap(r=>{
  try{return [{...modListing({...r,public:true,kind}),stars:r.stars,seen:r.seen}]}catch{return []}
})

// Only what the browser needs, and it checks each entry again.
export function catalog(rows,failed){
  return {version:1,failed:Math.min(failed,100),releases:rows.map(r=>({...pin(r),kind,public:true,info:r.info,stars:r.stars}))}
}
// An entry that is not valid is left out. It must not take the others with it.
export function readCatalog(data){
  if(data?.version!==1||!Array.isArray(data.releases)||data.releases.length>most||
    !Number.isInteger(data.failed)||data.failed<0||data.failed>100)throw Error('Invalid catalog')
  const rows=new Map()
  let {failed}=data
  for(const record of data.releases)try{
    const next=modListing(record)
    if(!rows.has(next.id))rows.set(next.id,{...next,stars:Number.isSafeInteger(record.stars)&&record.stars>=0?record.stars:0})
  }catch{failed++}
  return {rows:[...rows.values()],failed}
}

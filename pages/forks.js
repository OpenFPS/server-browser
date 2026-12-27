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
export async function scan(load=read){
  const list=await load(api+base+'/forks?sort=newest&per_page=100',2*1024*1024)
  if(!Array.isArray(list))throw Error('Fork list unavailable')
  const candidates=list.filter(f=>f.fork&&f.has_pages&&!f.private&&!f.archived&&!f.disabled)
  const rows=[]
  let failed=0
  async function inspect(){
    while(candidates.length){
      const fork=candidates.shift()
      try{
        const name=fork.full_name
        const record=await load(project(name)+'release.json',16384)
        if(record?.public!==true)continue
        if(record.name!==name||!/^[-\w./]+$/.test(fork.default_branch))throw Error()
        const info=pin(record)
        const head=await load(api+name+'/branches/'+encodeURIComponent(fork.default_branch),131072)
        if(head.commit?.sha!==info.sha)throw Error('Outdated deployment')
        rows.push({...modListing(record),stars:Number.isSafeInteger(fork.stargazers_count)?fork.stargazers_count:0})
      }catch{failed++}
    }
  }
  await Promise.all(Array.from({length:5},inspect))
  return {rows:rows.sort((a,b)=>b.stars-a.stars||a.name.localeCompare(b.name)),failed}
}

// Only what the browser needs, and it checks each entry again.
export function catalog(rows,failed){
  return {version:1,failed,releases:rows.map(r=>({...pin(r),kind,public:true,info:r.info,stars:r.stars}))}
}
export function readCatalog(data){
  if(data?.version!==1||!Array.isArray(data.releases)||data.releases.length>100||
    !Number.isInteger(data.failed)||data.failed<0||data.failed>100)throw Error('Invalid catalog')
  const ids=new Set()
  // A match host from before may still list drills, which are gone.
  const rows=data.releases.filter(r=>r?.kind!=='range-v1').map(record=>{
    const next=modListing(record)
    if(ids.has(next.id))throw Error('Duplicate release')
    ids.add(next.id)
    return {...next,stars:Number.isSafeInteger(record.stars)&&record.stars>=0?record.stars:0}
  })
  return {rows,failed:data.failed}
}

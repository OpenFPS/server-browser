import {scan,rangeListing,readCatalog} from './forks.js'
import {live} from './deployment.js'
import {endpoints,parseRooms,sessionMode} from '../game/pages/live.js'
import {project,fetchBytes,storageKey} from '../game/pages/policy.js'
const $=selector=>document.querySelector(selector)
import {game} from '../game/pages/project.js'
import {link} from '../game/pages/listing.js'
import {modLine} from '../game/runtime/public/mod-info.js'
const base='https://github.com/'+game
const decode=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes)
const json=async (path,max=131072,timeout)=>JSON.parse(decode(await fetchBytes(path,max,timeout)))
let directory,tab='all'
let favorites=new Set()
const rooms=[]
// Stars used to be saved under the repository's name. Read those until a new save replaces them.
const favoritesKey='cc:v1:favorites'
const oldFavoritesKey=storageKey('pearsonkyle/counter-strike-community-web','directory','favorites')
function readFavorites(){
  try{return localStorage.getItem(favoritesKey)??localStorage.getItem(oldFavoritesKey)}catch{return null}
}
function saveFavorites(){
  try{localStorage.setItem(favoritesKey,JSON.stringify([...favorites]));return true}catch{return false}
}
const service=endpoints(live,location.origin)
let matches=new Map(),pending=false,timer,failures=0,selected=''
const dialog=$('#info')
const search=$('[type=search]')
const gamePath=r=>r.id==='classic'||r.info?'./dust2/':'./quickdraw/'
const roomKey=r=>r.session||r.room||r.id
const title=r=>r.maker?r.TITLE+' by '+r.maker:r.TITLE
const format=r=>r.info?'Solo · Friends':r.preset?'Solo drill':r.id==='classic'?'Solo · 1v1–5v5':'Solo · 2–10'
const plural=(n,word)=>n+' '+word+(n===1?'':'s')
function schedule(){
  clearTimeout(timer)
  if(service&&!document.hidden&&!pending)
    timer=setTimeout(refreshMatches,failures?Math.min(60000,5000*2**failures):tab==='live'?5000:20000)
}
async function refreshMatches(){
  if(!service||pending||document.hidden)return
  pending=true
  clearTimeout(timer)
  $('#retryLive').disabled=true
  const start=performance.now()
  let next=new Map()
  try{
    next=parseRooms(await json(service.api,4096,4500))
    failures=0
    $('#latency').textContent=Math.round(performance.now()-start)+' ms API'
    $('#players').textContent=plural([...next.values()].reduce((n,r)=>n+r.players,0),'player')
    $('#health').textContent='API online'
    $('#health').dataset.state='on'
  }catch{
    failures++
    $('#health').textContent='API offline'
    $('#health').dataset.state='off'
    $('#players').textContent='Players unknown'
    $('#latency').textContent=''
  }finally{
    pending=false
    $('#retryLive').disabled=false
    schedule()
  }
  const changed=JSON.stringify([...matches])!==JSON.stringify([...next])
  matches=next
  if(changed||failures===1||!next.size)render()
}
function pick(id,game=''){
  tab=id
  selected=game
  search.value=''
  $('#openOnly').checked=id==='live'
  for(const button of document.querySelectorAll('nav button'))button.setAttribute('aria-pressed',button.id===id)
  render()
  schedule()
}
function render(){
  const multi=tab==='live'
  $('#panelList').hidden=tab==='create'
  $('#host').hidden=tab!=='create'
  $('#total').hidden=tab==='create'
  $('#openLabel').hidden=!multi
  $('#retryLive').hidden=!service||!multi
  $('#columns span:nth-child(3)').textContent=multi?'Players':'Modes'
  $('#discovery').hidden=tab!=='all'||!directory.solo
  const q=search.value.trim().toLowerCase()
  const list=multi?[...matches].flatMap(([id,m])=>{
    if(!m.active||!m.players)return []
    const mode=sessionMode(id)
    const game=rooms.find(r=>roomKey(r)===(mode||id))
    return game?[mode?{...game,session:id,label:m.name}:game]:[]
  }):rooms
  const visible=list.filter(r=>{
    const m=matches.get(roomKey(r))
    if(multi&&(!m||selected&&selected!==r.id||$('#openOnly').checked&&m.players===m.capacity))return false
    if(tab==='saved'&&!favorites.has(r.id))return false
    return [r.label||'',r.TITLE,r.MAP,r.MODE,r.id,format(r)].some(v=>v.toLowerCase().includes(q))
  })
  const focus=document.activeElement
  const active=focus.closest('article')?.dataset.room
  $('#games').replaceChildren()
  $('#total').textContent=plural(visible.length,multi?'room':'game')
  $('#notice').hidden=!!visible.length
  $('#notice').textContent=multi&&!service?'Multiplayer is available on the official live deployment.':
    multi&&failures?'Live directory unavailable. Play solo from All.':
    tab==='saved'&&!favorites.size?'Select a star beside a game to save it here.':
    multi?'No matching public games. To host, choose a game in All and select Multiplayer in its lobby.':'No matching games.'
  for(const r of visible){
    const card=$('template').content.firstElementChild.cloneNode(true)
    card.dataset.room=roomKey(r)
    const el=s=>card.querySelector(s)
    el('img').src='./'+r.cover+'.jpg'
    el('code').textContent=r.MAP
    el('small').textContent=r.session?r.TITLE+' · '+r.MODE:r.maker?'by '+r.maker+' · '+r.MODE:r.MODE
    el('h2').textContent=r.label||r.TITLE
    const m=matches.get(roomKey(r))
    const full=m&&m.players===m.capacity
    el('strong').textContent=multi?(full?'Full':'In match')+' · '+m.players+' / '+m.capacity:
      r.preset&&m?'Solo · 2–10':format(r)
    const star=el('.star')
    star.setAttribute('aria-label','Favorite '+title(r))
    star.setAttribute('aria-pressed',favorites.has(r.id))
    star.onclick=()=>{
      if(!favorites.delete(r.id))favorites.add(r.id)
      const saved=saveFavorites()
      render()
      if(!saved){$('#notice').hidden=false;$('#notice').textContent='Storage disabled. Favorites only last until reload.'}
    }
    const action=el('.start')
    const params=new URLSearchParams(r.info?link(r):r.preset?{fork:r.id,preset:JSON.stringify(r.preset)}:{})
    if(!multi&&r.room&&matches.has(r.room))params.set('shared',r.room)
    if(multi){
      if(!r.session)params.set('live','1')
      if(r.session)params.set('session',r.session)
      if(r.room)params.set('room',r.room)
      action.classList.add('joinLive')
    }
    action.textContent=multi?full?'Full':'Join':directory.solo?'Play':'Host guide'
    if(!multi||!full)action.href=directory.solo?gamePath(r)+(params.size?'?'+params:''):base+r.guide
    action.setAttribute('aria-label',action.textContent+' '+(r.label||title(r)))
    el('.find').hidden=multi||!!r.maker&&!matches.has(r.room)||!service
    el('.find').setAttribute('aria-label','Search for open games · '+title(r))
    el('.find').onclick=()=>{
      pick('live',r.id)
      search.value=r.TITLE
      const target=$('.joinLive[href]')||$('#retryLive')
      target.focus()
    }
    el('.details').setAttribute('aria-label','Info · '+title(r))
    el('.details').onclick=()=>{
      $('#title').textContent=r.label||r.TITLE
      $('#info p').textContent=r.DESCRIPTION
      $('.credit').textContent=(r.info?modLine(r.info).replace(/^.*?· /,'')+' · ':'')+(r.maker?r.name+' · v'+r.VERSION+' · '+r.sha.slice(0,8):format(r))+
        (m?' · '+m.players+' of '+m.capacity+' players. Public matches run on the community host.':r.info?' · Runs in a sandbox. Not reviewed.':r.preset?' · Solo practice':'')
      dialog.showModal()
    }
    $('#games').append(card)
    if(active===roomKey(r))el('.'+focus.classList[0])?.focus({preventScroll:true})
  }
  if(active&&document.activeElement===document.body&&!dialog.open)($('#games button')||$('#'+tab)).focus()
}
async function discover(manual=false){
  const status=$('#discovery span')
  $('#scan').disabled=true
  status.textContent='Looking for community games…'
  // Drop old results before revalidation, including when GitHub is offline.
  for(let i=rooms.length-1;i>=0;i--)if(rooms[i].discovered)rooms.splice(i,1)
  render()
  try{
    let shared
    if(service&&live==='public'&&!manual){
      try{shared=await readCatalog(await json(service.api+'?catalog=1',524288,3500),directory.primary)}catch{}
    }
    const {rows,failed}=shared||await scan(directory.primary)
    for(const row of rows){
      if(!rooms.some(r=>r.id===row.id))
        rooms.push({...row,discovered:true})
    }
    status.textContent=rows.length+' community games'+(failed?' · '+failed+' unavailable or out of date':'')
    render()
  }catch{status.textContent='GitHub unavailable or rate limited. Try again later.'}
  finally{$('#scan').disabled=false}
}
async function start(){
  directory=await json('./directory.json')
  project(directory.name)
  try{
    const saved=JSON.parse(readFavorites())
    if(Array.isArray(saved))favorites=new Set(saved.filter(id=>typeof id==='string'))
  }catch{}
  if(directory.release)rooms.push(await rangeListing(directory.release,directory.primary))
  rooms.push(
    {id:'classic',solo:directory.solo===true,TITLE:'Classic Dust2',MAP:'de_dust2',MODE:'Bomb defusal',DESCRIPTION:'Choose a team, customize your loadout and attack or defend two bomb sites.',cover:'classic-team4',guide:'/blob/main/docs/development.md#classic-runtime'},
    {id:'quickdraw',solo:directory.solo===true,TITLE:'Quickdraw',MAP:'Long A',MODE:'Target race',DESCRIPTION:'Win ten targets with rotating weapons. Compare your accuracy and response time after each round.',cover:'quickdraw',guide:'/tree/main/mods/quickdraw'})
  for(const button of document.querySelectorAll('nav button')){
    button.disabled=false
    button.onclick=()=>pick(button.id)
  }
  $('#info button').onclick=()=>dialog.close()
  search.oninput=()=>{selected='';render()}
  $('#openOnly').onchange=render
  $('#retryLive').onclick=refreshMatches
  $('#scan').onclick=()=>discover(true)
  if(service){
    document.addEventListener('visibilitychange',()=>document.hidden?clearTimeout(timer):refreshMatches())
    refreshMatches()
  }else $('#health').textContent='Local catalog'
  pick(new URLSearchParams(location.search).get('tab')==='live'?'live':'all')
  if(directory.solo)discover()
  controller()
}
function controller(){
  let previous=[],repeat=0
  const hint=$('#hint'),defaultHint=hint.textContent
  function poll(now){
    requestAnimationFrame(poll)
    if(document.hidden)return
    const pad=Array.from(navigator.getGamepads?.()||[]).find(p=>p?.mapping==='standard')
    if(!pad){
      if(previous.length){previous=[];hint.textContent=defaultHint}
      return
    }
    if(!previous.length)hint.textContent='D-pad Move · A Select · B Back · LB / RB Tabs'
    const down=pad.buttons.map(b=>b.pressed)
    for(const [i,value] of [ -pad.axes[1],pad.axes[1],-pad.axes[0],pad.axes[0] ].entries())
      down[i+12]||=value>.6
    const pressed=i=>down[i]&&!previous[i]
    if(!down.some(Boolean)){previous=down;return}
    const modal=$('dialog[open]')
    const items=Array.from((modal||document).querySelectorAll('button:not(:disabled),a[href],input')).filter(e=>e.getClientRects().length)
    const current=items.indexOf(document.activeElement)
    if(pressed(1)){
      if(modal)modal.close()
      else{pick('all');$('#all').focus()}
    }else if(!modal&&(pressed(4)||pressed(5))){
      const tabs=Array.from(document.querySelectorAll('nav button'))
      const button=tabs[(tabs.indexOf($('#'+tab))+(pressed(5)?1:3))%4]
      button.click()
      button.focus()
    }else if(pressed(0)){
      if(current<0)items[0]?.focus()
      else items[current].click()
    }else{
      const dir=[12,13,14,15].find(i=>down[i])
      if(dir&&(pressed(dir)||now>repeat)){
        const delta=dir===12||dir===14?-1:1
        const row=items[current]?.closest('article')
        const sibling=row&&(delta<0?row.previousElementSibling:row.nextElementSibling)
        const target=dir<=13&&sibling?.querySelector('.'+items[current].classList[0])
        const next=target||items[current<0?0:(current+delta+items.length)%items.length]
        next?.focus()
        if(next?.matches('#host a'))next.scrollIntoView({block:'center'})
        repeat=now+(pressed(dir)?350:160)
      }
    }
    previous=down
  }
  requestAnimationFrame(poll)
}
start().catch(()=>{$('#notice').textContent='Could not load the directory. Please reload.'})

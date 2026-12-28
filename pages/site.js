import {scan,readCatalog,remembered} from './forks.js'
import {live} from './deployment.js'
import {endpoints,parseRooms,sessionMode} from '../game/pages/live.js'
import {project,fetchBytes} from '../game/pages/policy.js'
const $=selector=>document.querySelector(selector)
import {game} from '../game/pages/project.js'
import {readCommunity,ranked,poor,rating} from './rank.js'
import {link} from '../game/pages/listing.js'
import {modLine} from '../game/runtime/public/mod-info.js'
import {inline} from '../game/runtime/public/markdown.js'
const base='https://github.com/'+game
const decode=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes)
const json=async (path,max=131072,timeout)=>JSON.parse(decode(await fetchBytes(path,max,timeout)))
let directory,tab='all'
let favorites=new Set()
const rooms=[]
const favoritesKey='cc:v1:favorites'
function readFavorites(){
  try{return localStorage.getItem(favoritesKey)}catch{return null}
}
function saveFavorites(){
  try{localStorage.setItem(favoritesKey,JSON.stringify([...favorites]));return true}catch{return false}
}
const service=endpoints(live,location.origin)
// Covers in a grid, or one game per line. Remembered on this device.
const viewKey='cc:v1:view'
function show(view){
  $('#games').classList.toggle('grid',view==='grid')
  $('#columns').hidden=view==='grid'
  for(const button of document.querySelectorAll('#views button'))button.setAttribute('aria-pressed',button.dataset.view===view)
}
let matches=new Map(),pending=false,timer,failures=0,selected=''
const dialog=$('#info')
// Votes and stars from the match host. Without them the page works as before.
const ratings=service?.api.replace('/v1/rooms','/v1/community')
let community=null,order=''
const about=r=>community?.games.get(r.id),mine=r=>community?.mine.get(r.id)
async function talk(path='',method='GET'){
  const res=await fetch(ratings+path,{method,credentials:'include',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(6000)})
  const text=await res.text()
  if(text.length>1048576)throw Error('Too large')
  const data=JSON.parse(text)
  if(!res.ok)throw Object.assign(Error(typeof data.error==='string'?data.error.slice(0,120):'Unavailable'),{status:res.status})
  community=readCommunity(data)
  // Stars given on another device.
  for(const [id,own] of community.mine)if(own.star)favorites.add(id)
  account()
  render()
}
function account(){
  const box=$('#account')
  box.hidden=!community?.signIn
  box.replaceChildren()
  if(box.hidden)return
  if(!community.login){
    const a=document.createElement('a')
    a.href=ratings+'/login';a.textContent='Sign in with GitHub to vote'
    return box.append(a)
  }
  const out=document.createElement('button')
  out.textContent='Sign out';out.onclick=()=>talk('/logout','POST').catch(()=>{})
  box.append('Signed in as '+community.login+' ',out)
}
const usual='One vote per person keeps the lists fair. We only read your public GitHub name, and you can play without signing in.'
function signIn(title='Sign in to vote',text=usual,again=true){
  $('#signTitle').textContent=title;$('#signIn p').textContent=text
  $('#github').hidden=!again;$('#github').href=ratings+'/login'
  $('#signIn button').textContent=again?'Not now':'Close'
  if(!$('#signIn').open)$('#signIn').showModal()
}
async function rate(r,what,value){
  if(!community.login)return signIn()
  try{await talk('/rate?'+new URLSearchParams({game:r.id,[what]:value}),'POST')}
  catch(error){
    if(error.status===401)return signIn()
    signIn('That did not count',error.status?error.message:'The match host did not answer. Try again later.',false)
  }
}
const search=$('[type=search]')
const roomKey=r=>r.session||r.id
const title=r=>r.maker?r.TITLE+' by '+r.maker:r.TITLE
const format=r=>r.info?'Solo · Friends':'Solo · 1v1–5v5'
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
  $('#openLabel').hidden=!multi
  $('#retryLive').hidden=!service||!multi
  $('#columns span:nth-child(3)').textContent=multi?'Players':'Modes'
  $('#lists').hidden=tab!=='all'||!community?.signIn
  $('#discovery').hidden=tab!=='all'||!directory.solo
  const q=search.value.trim().toLowerCase()
  const list=multi?[...matches].flatMap(([id,m])=>{
    if(!m.active||!m.players)return []
    const mode=sessionMode(id)
    const game=rooms.find(r=>roomKey(r)===(mode||id))
    return game?[mode?{...game,session:id,label:m.name}:game]:[]
  }):tab==='all'&&order&&community?.signIn?ranked(rooms,community.games,order):rooms
  const visible=list.filter(r=>{
    const m=matches.get(roomKey(r))
    if(multi&&(!m||selected&&selected!==r.id||$('#openOnly').checked&&m.players===m.capacity))return false
    if(tab==='saved'&&!favorites.has(r.id))return false
    if(community?.removed.has(r.id))return false
    return [r.label||'',r.TITLE,r.MAP,r.MODE,r.id,format(r)].some(v=>v.toLowerCase().includes(q))
  })
  // Most people who tried these did not like them. Your own favorites stay.
  const low=tab==='all'?visible.filter(r=>poor(about(r))&&!favorites.has(r.id)):[]
  if(!$('#showPoor').checked)for(const r of low)visible.splice(visible.indexOf(r),1)
  $('#poorLabel').hidden=!low.length
  $('#poorLabel span').textContent='Show '+plural(low.length,'low-rated game')
  const focus=document.activeElement
  const active=focus.closest('article')?.dataset.room
  $('#games').replaceChildren()
  $('#total').textContent=plural(visible.length,multi?'open room':tab==='saved'?'favorite':'game')
  $('#notice').hidden=!!visible.length
  $('#notice').textContent=multi&&!service?'Multiplayer is available on the official live deployment.':
    multi&&failures?'Live directory unavailable. Play solo from Browse.':
    tab==='saved'&&!favorites.size?'Select a star beside a game to save it here.':
    order==='week'&&tab==='all'&&!q?'No votes this week yet. Play something and be the first.':
    order==='stars'&&tab==='all'&&!q?'No stars yet. Give the first one.':
    multi?'No matching public games. To host, choose a game in Browse and select Multiplayer in its lobby.':'No matching games.'
  for(const r of visible){
    const card=$('template').content.firstElementChild.cloneNode(true)
    card.dataset.room=roomKey(r)
    const el=s=>card.querySelector(s)
    el('img').src='./'+r.cover+'.jpg'
    el('code').textContent=r.MAP
    el('small').textContent=r.session?r.TITLE+' · '+r.MODE:r.maker?'by '+r.maker+' · '+(r.info&&community?.signIn?rating(about(r)):r.MODE):r.MODE
    el('h2').textContent=r.label||r.TITLE
    const m=matches.get(roomKey(r))
    const full=m&&m.players===m.capacity
    el('strong').textContent=multi?(full?'Full':'In match')+' · '+m.players+' / '+m.capacity:format(r)
    const star=el('.star')
    star.setAttribute('aria-label','Favorite '+title(r))
    star.setAttribute('aria-pressed',favorites.has(r.id))
    star.onclick=()=>{
      const on=!favorites.delete(r.id)
      if(on)favorites.add(r.id)
      const saved=saveFavorites()
      render()
      // Signed in, it counts for everybody's list too.
      if(r.maker&&community?.login&&on!==!!mine(r)?.star)rate(r,'star',Number(on))
      if(!saved){$('#notice').hidden=false;$('#notice').textContent='Storage disabled. Favorites only last until reload.'}
    }
    if(r.maker&&community?.signIn&&!multi)for(const [name,value] of [['up',1],['down',-1]]){
      const button=el('.'+name),on=mine(r)?.vote===value
      button.hidden=false
      button.setAttribute('aria-pressed',on)
      button.setAttribute('aria-label',(value>0?'Good game · ':'Bad game · ')+title(r))
      button.onclick=()=>rate(r,'vote',on?0:value)
    }
    const action=el('.start')
    const params=new URLSearchParams(r.info?link(r):{})
    if(multi){
      if(!r.session)params.set('live','1')
      if(r.session)params.set('session',r.session)
      action.classList.add('joinLive')
    }
    action.textContent=multi?full?'Full':'Join':directory.solo?'Play':'Host guide'
    if(!multi||!full)action.href=directory.solo?'./'+(r.page??'dust2')+'/'+(params.size?'?'+params:''):base+r.guide
    action.setAttribute('aria-label',action.textContent+' '+(r.label||title(r)))
    el('.find').hidden=multi||!!r.maker||!service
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
      $('#info p').replaceChildren(...inline(r.DESCRIPTION))
      $('.credit').textContent=(r.info?modLine(r.info).replace(/^.*?· /,'')+' · ':'')+(r.maker?r.name+' · v'+r.VERSION+' · '+r.sha.slice(0,8):format(r))+
        (m?' · '+m.players+' of '+m.capacity+' players. Public matches run on the community host.':r.info?' · Runs in a sandbox. Not reviewed.':'')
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
  try{
    let shared
    if(service&&live==='public'&&!manual){
      try{shared=readCatalog(await json(service.api+'?catalog=1',2097152,3500))}catch{}
    }
    // What is on the page stays there until there is something newer.
    const found=shared?null:await scan(),known=rooms.filter(r=>r.discovered)
    const rows=shared?.rows??remembered(known,found),failed=shared?.failed??found.missed.length
    for(const row of known)rooms.splice(rooms.indexOf(row),1)
    for(const row of rows)if(!rooms.some(r=>r.id===row.id))rooms.push({seen:Date.now(),...row,discovered:true})
    status.textContent=plural(rows.length,'community game')+(failed?' · '+failed+' not reachable right now':'')
    render()
  }catch{status.textContent='GitHub unavailable or rate limited. '+(rooms.some(r=>r.discovered)?'Showing the last list.':'Try again later.')}
  finally{$('#scan').disabled=false}
}
async function start(){
  directory=await json('./directory.json')
  project(directory.name)
  try{
    const saved=JSON.parse(readFavorites())
    if(Array.isArray(saved))favorites=new Set(saved.filter(id=>typeof id==='string'))
  }catch{}
  rooms.push(
    {id:'classic',solo:directory.solo===true,TITLE:'Classic Dust2',MAP:'de_dust2',MODE:'Bomb defusal',DESCRIPTION:'Choose a team, customize your loadout and attack or defend two bomb sites.',cover:'classic-team4',guide:'/blob/main/docs/development.md#classic-runtime'},
    {id:'office',page:'office',solo:directory.solo===true,TITLE:'Classic Office',MAP:'cs_office',MODE:'Hostage rescue',DESCRIPTION:'Lead the hostages out through the snow, or keep the rescuers away from them.',cover:'classic-office',guide:'/blob/main/docs/development.md#classic-runtime'})
  for(const button of document.querySelectorAll('nav button')){
    button.disabled=false
    button.onclick=()=>pick(button.id)
  }
  $('#info button').onclick=()=>dialog.close()
  search.oninput=()=>{selected='';render()}
  $('#openOnly').onchange=$('#showPoor').onchange=render
  for(const button of document.querySelectorAll('#lists button'))button.onclick=()=>{
    order=button.dataset.list
    for(const b of document.querySelectorAll('#lists button'))b.setAttribute('aria-pressed',b===button)
    render()
  }
  let view='grid'
  try{if(localStorage.getItem(viewKey)==='list')view='list'}catch{}
  show(view)
  for(const button of document.querySelectorAll('#views button'))button.onclick=()=>{
    show(button.dataset.view)
    try{localStorage.setItem(viewKey,button.dataset.view)}catch{}
  }
  $('#signIn button').onclick=()=>$('#signIn').close()
  $('#retryLive').onclick=refreshMatches
  $('#scan').onclick=()=>{discover(true);if(ratings)talk().catch(()=>{})}
  if(service){
    talk().catch(()=>{})
    // Back from GitHub.
    const came=new URLSearchParams(location.search).get('signin')
    if(came){
      history.replaceState(null,'',location.pathname)
      const why={failed:'GitHub did not confirm the sign-in. Try again.',new:'Your GitHub account is less than two weeks old. You can play now and vote later.',busy:'Too many attempts. Try again in ten minutes.'}
      if(Object.hasOwn(why,came))signIn('Not signed in',why[came],came==='failed')
    }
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

const $ = selector => document.querySelector(selector)
let rooms = [], savedOnly = false, pending = false, failed = false
let selected
let login
const favoriteKey='cc:v1:local-directory:favorites'
const guestFavorites = new Set()
let favorites = guestFavorites
const saving=new Set()
try {
  for (const id of JSON.parse(localStorage.getItem(favoriteKey) ?? localStorage.getItem('favorites') ?? '[]')) favorites.add(id)
} catch {}

async function account(){
  if(location.hostname!=='127.0.0.1')return
  try{
    const res=await fetch('/auth/me')
    if(!res.ok)throw Error()
    const user=await res.json()
    login=user.login
    favorites=login?new Set(user.favorites):guestFavorites
    $('#account').textContent=login?'★ Synced with your GitHub account':'Favorites on this device'
    if(rooms.length)render()
  }catch{$('#account').textContent='Account unavailable'}
}
async function toggleStar(id){
  if(saving.has(id))return
  const add=!favorites.has(id)
  if(login){
    saving.add(id)
    try{
      const res=await fetch('/auth/favorites/'+id+'/'+Number(add),{method:'POST'})
      if(!res.ok)throw Error()
    }catch{
      await account()
      $('#account').textContent='Favorite not saved. Check sign-in and retry.'
      return
    }finally{saving.delete(id)}
  }
  if(add)favorites.add(id)
  else favorites.delete(id)
  if(!login)try { localStorage.setItem(favoriteKey,JSON.stringify([...favorites])) } catch {}
  render()
}
function render() {
  const list = $('section')
  const query = $('input').value.trim().toLowerCase()
  const mode=$('#modeFilter').value,status=$('#availability').value,order=$('#order').value
  const modes=new Set(rooms.map(r=>r.mode))
  if(mode)modes.add(mode)
  const menu=$('#modeFilter')
  if(menu.dataset.values!==JSON.stringify([...modes])){
    menu.dataset.values=JSON.stringify([...modes])
    menu.replaceChildren(new Option('All modes',''),...[...modes].sort().map(m=>new Option(m,m)))
    menu.value=mode
  }
  const visible = rooms.filter(r => (!savedOnly || favorites.has(r.id)) &&
    (!mode || r.mode===mode) &&
    (!status || (status==='open'?r.status && r.status.players<r.status.capacity:
      status==='active'?r.status?.active:r.status && !r.status.active)) &&
    [r.title,r.mode,r.map].some(s=>s.toLowerCase().includes(query)))
  if(order==='players')visible.sort((a,b)=>(b.status?.players??-1)-(a.status?.players??-1))
  if(order==='votes')visible.sort((a,b)=>b.score-a.score)
  if(order==='name')visible.sort((a,b)=>a.title.localeCompare(b.title))
  $('#saved').textContent='★ Favorites ('+rooms.filter(r=>favorites.has(r.id)).length+')'
  $('#total').textContent = failed ? 'Unavailable' : rooms.filter(r=>r.status).length+' online'
  $('#message').hidden = !failed && visible.length > 0
  $('#message').textContent = failed ? 'Directory unavailable. Try refreshing.' :
    query || mode || status ? 'No matches. Reset filters to see more servers.' : savedOnly ? 'Star a server to save it here.' : 'No public servers.'
  if(!visible.some(r=>r.id===selected))selected=visible[0]?.id
  $('.browser').hidden=!visible.length
  $('#count').textContent=visible.length+' server'+(visible.length===1?'':'s')+' · '+visible.reduce((n,r)=>n+(r.status?.players||0),0)+' connected'
  const focus = document.activeElement
  const active = focus.closest('article')?.id
  const button = focus.getAttribute('aria-label')
  list.replaceChildren()
  for (const r of visible) {
    const card = $('template').content.firstElementChild.cloneNode(true)
    const el = s=>card.querySelector(s)
    card.id = 'room-'+r.id
    for(const img of card.querySelectorAll('img')){
      if(r.cover)img.src=r.cover
      else img.remove()
    }
    const select=el('.selectRoom')
    select.setAttribute('aria-pressed',selected===r.id)
    select.setAttribute('aria-label','Preview '+r.title)
    select.onclick=()=>{
      selected=r.id
      for(const item of list.querySelectorAll('.selectRoom'))item.setAttribute('aria-pressed',item===select)
    }
    select.onkeydown=e=>{
      if(!['ArrowDown','ArrowUp'].includes(e.key))return
      e.preventDefault()
      const next=e.key==='ArrowDown'?card.nextElementSibling:card.previousElementSibling
      const row=next?.querySelector('.selectRoom')
      row?.click()
      row?.focus()
    }
    el('b').textContent=r.title
    el('.mode').textContent=r.mode
    el('.cover code').textContent=r.map
    el('code').textContent = r.map
    el('small').textContent = r.mode
    el('h2').textContent = r.title
    el('p').textContent = r.description
    const star = el('.star')
    star.setAttribute('aria-pressed', favorites.has(r.id))
    star.title=(favorites.has(r.id)?'Remove from':'Add to')+' favorites'
    star.setAttribute('aria-label','Favorite '+r.title)
    star.onclick = () => toggleStar(r.id)
    el('output').textContent = r.score
    el('.votes').querySelectorAll('button').forEach((b,i)=>{
      const value = i ? -1 : 1
      b.setAttribute('aria-pressed',r.mine===value)
      b.onclick = () => update('/api/rooms/'+r.id+'/vote/'+(r.mine===value?0:value))
    })
    const s = r.status
    el('.capacity').textContent=s?s.players+' / '+s.capacity:'—'
    const full = s && s.players >= s.capacity
    el('strong').textContent = !s?'Offline':full?'Full':s.active?'In match':'Online'
    el('strong').classList.toggle('live',!!s)
    el('.stats span').textContent = !s?'Unavailable':s.active?
      s.players+' / '+s.capacity+' players':'0 players · Up to '+s.capacity
    const play = el('.play')
    play.textContent = !s?'Offline':full?'Server full':s.active?'Join match →':'Play now →'
    if (s && !full){
      play.href = 'http://'+location.hostname+':'+r.port+'/'
      select.ondblclick=()=>play.click()
    }
    list.append(card)
    if (card.id===active) [...card.querySelectorAll('[aria-label]')].find(el=>el.getAttribute('aria-label')===button)?.focus({preventScroll:true})
  }
}
async function update(vote) {
  if (pending) return
  pending = true
  try {
    if (vote && !(await fetch(vote,{method:'POST'})).ok) throw Error()
    const res = await fetch('/api/rooms')
    if (!res.ok) throw Error()
    const next = await res.json()
    const changed = failed || JSON.stringify(next)!==JSON.stringify(rooms)
    failed = false
    rooms = next
    if (changed || !rooms.length) render()
  } catch {
    failed = true
    rooms = []
    render()
  } finally { pending = false }
}
$('#all').onclick = $('#saved').onclick = e=>{
  savedOnly = e.currentTarget.id==='saved'
  $('#all').setAttribute('aria-pressed',!savedOnly)
  $('#saved').setAttribute('aria-pressed',savedOnly)
  render()
}
$('input').oninput = render
for(const field of document.querySelectorAll('#filters select'))field.onchange=render
$('#clear').onclick=()=>{
  for(const field of document.querySelectorAll('#filters select'))field.value=''
  $('input').value=''
  render()
}
$('#refresh').onclick = ()=>{account();update()}
window.addEventListener('focus',()=>{if(!saving.size)account()})
await account()
update()
setInterval(()=>{if (!document.hidden) update()},5000)

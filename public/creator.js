const $=id=>document.getElementById(id)
const hub=$('hub'), body=$('creatorBody')
function add(parent,tag,text){
  const el=document.createElement(tag)
  el.textContent=text
  parent.append(el)
  return el
}
async function json(url,method='GET'){
  const r=await fetch(url,{method})
  if(!r.ok)throw Error()
  return r.json()
}
async function openHub(){
  if(!hub.open)hub.showModal()
  body.replaceChildren()
  $('notice').textContent=''
  if(location.hostname!=='127.0.0.1'){
    $('notice').textContent='Creator tools are available on the host computer during local testing.'
    return
  }
  try{
    const {enabled,login}=await json('/auth/me')
    if(!enabled){
      $('notice').textContent='GitHub sign-in needs an OAuth app. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in the host .env file and restart the directory.'
      return
    }
    if(!login){
      add(body,'a','Continue with GitHub →').href='/auth/login'
      if(location.hash==='#denied')$('notice').textContent='Sign-in failed or expired. Try again.'
      return
    }
    add(body,'b','@'+login)
    add(body,'button','Sign out').onclick=async()=>{await fetch('/auth/logout',{method:'POST'});location.replace('/')}
    const forks=await json('/auth/forks')
    if(!forks.length)add(body,'p','No public forks found for this account.')
    for(const fork of forks){
      const row=add(body,'div','')
      add(row,'p',fork.name+' · ★ '+fork.stars)
      if(fork.sha)add(row,'code',fork.sha.slice(0,10)+(fork.approved?' · Approved':' · Awaiting review'))
      for(const action of fork.sha?['submit','withdraw']:['submit']){
        const btn=add(row,'button',action==='submit'?'Submit latest':'Withdraw')
        btn.onclick=async()=>{
          btn.disabled=true
          try{
            await json('/auth/'+action+'?name='+encodeURIComponent(fork.name),'POST')
            await openHub()
            await releases()
          }catch{
            $('notice').textContent='Could not update this fork. Check ownership, public metadata and version, then try again.'
          }finally{btn.disabled=false}
        }
      }
    }
  }catch{$('notice').textContent='GitHub is unavailable. Try again later.'}
}
async function releases(){
  const list=$('releases')
  try{
    const items=await json('/api/releases')
    list.replaceChildren()
    for(const item of items){
      const row=add(list,'div','')
      add(row,'b',item.title+' · '+item.version)
      add(row,'p',item.mode+' · '+item.map+' · ★ '+item.stars)
      add(row,'p',item.description)
      const link=add(row,'a',item.name+' @ '+item.sha.slice(0,10)+' ↗')
      link.href='https://github.com/'+item.name+'/tree/'+item.sha
      link.rel='noreferrer'
    }
    list.parentElement.hidden=!items.length
  }catch{list.parentElement.hidden=true}
}
if($('publish'))$('publish').onclick=openHub
if(hub&&['#creator','#denied'].includes(location.hash))openHub()
releases()
setInterval(()=>{if(!document.hidden)releases()},60000)
if(hub){
  $('callbacks').textContent='http://127.0.0.1:'+location.port+'/\nhttp://127.0.0.1:'+location.port+'/auth/callback'
  for(const block of hub.querySelectorAll('pre')){
    const copy=document.createElement('button')
    copy.textContent='Copy'
    copy.onclick=async()=>{
      const code=block.querySelector('code')
      try{
        await navigator.clipboard.writeText(code.textContent)
        copy.textContent='Copied'
      }catch{
        const range=document.createRange()
        range.selectNodeContents(code)
        const selection=getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        copy.textContent='Selected'
      }
      setTimeout(()=>copy.textContent='Copy',1700)
    }
    block.prepend(copy)
  }
}

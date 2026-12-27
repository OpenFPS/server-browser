// Take a game off the list, on the match host: npm run moderate -- remove owner/repository "why"
import {store} from './community.mjs'
const [what='list',game='',reason='']=process.argv.slice(2),ratings=store(process.env.COMMUNITY_DB||'community.db'),id=game.toLowerCase()
if(what==='remove'){
  if(!reason.trim())throw Error('Say why: npm run moderate -- remove owner/repository "reason"')
  ratings.remove(id,reason.trim().slice(0,200));console.log('Removed '+id)
}else if(what==='restore')console.log(ratings.restore(id)?'Restored '+id:id+' was not removed')
else if(what==='list'){
  const totals=Object.entries(ratings.totals()).sort((a,b)=>b[1].down-a[1].down)
  for(const [name,n] of totals)console.log(name+': '+n.up+' up, '+n.down+' down, '+n.stars+' stars')
  for(const r of ratings.removed())console.log(r.game+' is removed: '+r.reason)
  if(!totals.length)console.log('No votes yet')
}else throw Error('Use list, remove or restore')
ratings.close()

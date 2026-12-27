// How community games are ranked and which ones start out hidden.
const count=n=>Number.isSafeInteger(n)&&n>=0
export function readCommunity(data){
  if(data?.version!==1||!data.games||typeof data.games!=='object'||!Array.isArray(data.removed)||data.login!=null&&typeof data.login!=='string')throw Error('Invalid ratings')
  const games=new Map()
  for(const [id,{up,down,stars,weekUp,weekDown}] of Object.entries(data.games)){
    if(![up,down,stars,weekUp,weekDown].every(count))throw Error('Invalid ratings')
    games.set(id,{up,down,stars,weekUp,weekDown})
  }
  return {signIn:data.signIn===true,login:data.login??null,games,mine:new Map(Object.entries(data.mine??{})),removed:new Set(data.removed)}
}
// How good a game surely is: the low end of what so few votes can tell (Wilson, 95%). 95 of 100 beats 1 of 1.
export function sure(up,down){
  const n=up+down,z=1.96
  if(!n)return 0
  const p=up/n
  return (p+z*z/(2*n)-z*Math.sqrt((p*(1-p)+z*z/(4*n))/n))/(1+z*z/n)
}
// Enough people voted, and most of them did not like it.
export const poor=g=>!!g&&g.up+g.down>=100&&g.up<g.down
export const lists={
  stars:{has:g=>g.stars>0,by:(a,b)=>b.stars-a.stars||sure(b.up,b.down)-sure(a.up,a.down)},
  week:{has:g=>g.weekUp>0,by:(a,b)=>sure(b.weekUp,b.weekDown)-sure(a.weekUp,a.weekDown)||b.weekUp-a.weekUp}
}
export function ranked(rows,games,name){
  const {has,by}=lists[name]
  return rows.filter(r=>r.maker&&games.has(r.id)&&has(games.get(r.id)))
    .sort((a,b)=>by(games.get(a.id),games.get(b.id))||a.id.localeCompare(b.id))
}
export function rating(g){
  const n=g?g.up+g.down:0
  return (n?Math.round(100*g.up/n)+'% of '+n+(n===1?' vote':' votes'):'No votes yet')+(g?.stars?' · ★ '+g.stars:'')
}

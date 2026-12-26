// Generate short-lived ICE credentials only on the server. A missing key,
// budget exhaustion or provider outage must never block the WSS fallback.
export function turnProvider(env=process.env,request=fetch){
  const {TURN_KEY_ID:key,TURN_KEY_API_TOKEN:token}=env
  if(!key&&!token)return null
  if(!/^[a-f0-9]{32}$/i.test(key)||!token)throw Error('Incomplete TURN configuration')
  const issued=[]
  return async(ttl=3600)=>{
    const now=Date.now()
    while(issued.length&&issued[0]<now-60000)issued.shift()
    if(issued.length>=24)return []
    issued.push(now)
    try{
      const res=await request('https://rtc.live.cloudflare.com/v1/turn/keys/'+key+'/credentials/generate-ice-servers',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(2500),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({ttl})
      })
      if(!res.ok)return []
      const {iceServers}=await res.json()
      const result=[]
      for(const s of iceServers){
        if(typeof s.username!=='string'||typeof s.credential!=='string')continue
        const urls=[s.urls].flat().filter(u=>typeof u==='string'&&/^turns?:turn\.cloudflare\.com:(3478|443|80)\?transport=(tcp|udp)$/.test(u))
        if(urls.length)result.push({urls,username:s.username,credential:s.credential})
      }
      return result
    }catch{return []}
  }
}
// Public matches over WebRTC. This machine only ever offers addresses of Cloudflare's relay, so
// players do not learn its own. Without credentials they stay on the WebSocket. Set MATCH_RTC=off
// to switch it off. A local preview connects directly.
const day=86400
export function matchRelay(production,publish,env=process.env,provide=production?turnProvider(env):null){
  if(env.MATCH_RTC==='off')return ()=>{}
  if(!production){publish({iceServers:[]});return ()=>{}}
  if(!provide)return ()=>{}
  let timer,stopped=false
  async function renew(){
    const servers=await provide(2*day)
    if(stopped)return
    // One address per player is enough.
    const iceServers=servers.map(s=>({...s,urls:s.urls.filter(u=>u==='turn:turn.cloudflare.com:3478?transport=udp')})).filter(s=>s.urls.length)
    if(iceServers.length)publish({iceServers,iceTransportPolicy:'relay'})
    // A connection lasts as long as the credentials it began with.
    timer=setTimeout(renew,iceServers.length?day/2*1000:300000)
    timer.unref()
  }
  renew()
  return ()=>{stopped=true;clearTimeout(timer)}
}

// Invite-only rooms never enter the directory. Bind each guest to its socket.
// Keep signaling and reliable control on WSS. Relay motion only when needed.
import {turnProvider} from './turn.mjs'
import {randomBytes} from 'node:crypto'
import {WebSocketServer} from 'ws'
import {modes} from './game/pages/live.js'
import {visitor,share} from './game/runtime/visitor.mjs'

// How long a host whose connection broke has to come back before a guest takes over.
const patience=8000
// How long a room stays open with nobody but its host.
const alone=3600000
export function servePeers(server,origin,host='127.0.0.1:8093',ice=turnProvider()){
  const rooms=new Map()
  // One visitor cannot take every connection, room or relay credential.
  const places=share(30),owned=share(3),credentials=share(20)
  let incoming=0,outgoing=0,relayed=0
  const report=process.env.PEER_METRICS==='true'&&setInterval(()=>{
    console.log('Peer traffic over 60s',JSON.stringify({rooms:rooms.size,sockets:hub.clients.size,incoming,outgoing,relayed}))
    incoming=outgoing=relayed=0
  },60000)
  const hub=new WebSocketServer({server,path:'/v1/rooms',maxPayload:65536,perMessageDeflate:false,
    verifyClient:({req})=>req.headers.origin===origin&&req.headers.host===host&&req.url==='/v1/rooms'&&
      req.headers['sec-websocket-protocol']==='friends-v1'&&hub.clients.size<80&&places.has(visitor(req))})
  const send=(s,data)=>{
    if(s.readyState!==1)return
    if(s.bufferedAmount>1024*1024)return s.close(4014)
    if(data.frame&&s.bufferedAmount>131072)return
    const wire=JSON.stringify(data)
    if(report){
      const bytes=Buffer.byteLength(wire)
      outgoing+=bytes
      if(data.frame)relayed+=bytes
    }
    s.send(wire)
  }
  function drop(room){
    rooms.delete(room.key)
    room.done()
  }
  function migrate(room){
    const saved=room.saved
    if(!saved)return false
    const willing=n=>n&&room.guests.get(n)?.readyState===1&&room.guests.get(n).eligible
    // Somebody who joined a moment ago may not be in the last save yet. They get a free seat.
    const successor=saved.seats.find(willing)??[...room.guests.keys()].find(willing)
    if(!successor)return false
    const owner=room.guests.get(successor)
    room.guests.delete(successor)
    room.owner=owner
    owner.promote()
    room.epoch++
    room.updated=Date.now()
    // Restart the interrupted round using bounded data only. Never deserialize
    // the old host's simulation, input state, scripts or player profiles.
    saved.round++
    saved.seats=saved.seats.map(n=>n===successor?0:room.guests.has(n)?n:null)
    send(owner,{promoted:true,epoch:room.epoch,saved,guests:[...room.guests.keys()]})
    for(const guest of room.guests.values())send(guest,{moved:true,epoch:room.epoch})
    return true
  }
  hub.on('connection',(s,req)=>{
    const who=visitor(req),leave=places.take(who)
    if(!leave)return s.terminate()
    s.once('close',leave)
    let room,id,count=0,bytes=0,signals=0
    s.promote=()=>{id=0;signals=0}
    const deadline=setTimeout(()=>s.close(4010),10000)
    const budget=setInterval(()=>{count=bytes=0},1000)
    s.alive=true
    s.on('pong',()=>s.alive=true)
    s.on('error',()=>s.terminate())
    s.on('close',code=>{
      clearTimeout(deadline);clearInterval(budget)
      if(!room)return
      if(id===0){
        if(room.owner!==s)return
        function succeed(){
          room.away=null
          if(room.ended||migrate(room))return
          drop(room)
          for(const guest of room.guests.values())guest.close(4011)
        }
        // Direct links keep playing meanwhile.
        if(s.ticket&&code===1006&&!s.lapsed&&!room.ended)room.away=setTimeout(succeed,patience).unref()
        else succeed()
      }else{
        function release(){
          if(room.guests.get(id)!==s)return
          room.guests.delete(id)
          send(room.owner,{left:id})
        }
        if(s.ticket&&code===1006&&rooms.has(room.key))setTimeout(release,12000).unref()
        else release()
      }
    })
    s.on('message',(raw,binary)=>{
      if(report)incoming+=raw.length
      bytes+=raw.length
      if(binary||++count>(id===0?650:220)||bytes>(id===0?6000000:240000))return s.close(4014)
      let m
      try{m=JSON.parse(raw)}catch{return s.close(4010)}
      if(!m||typeof m!=='object'||Array.isArray(m))return s.close(4010)
      if(!room){
        if(!modes.includes(m.mode)||typeof m.build!=='string'||!/^[a-f0-9]{40}$/.test(m.build))return s.close(4010)
        if(m.key==='new'){
          const done=rooms.size<8&&owned.take(who)
          if(!done)return s.close(4012)
          const key=randomBytes(24).toString('hex')
          room={key,mode:m.mode,build:m.build,owner:s,guests:new Map(),next:1,epoch:0,done,metAt:Date.now()}
          rooms.set(key,room)
          id=0
          if(m.recover===true)s.ticket=randomBytes(24).toString('hex')
          send(s,{created:key,ticket:s.ticket,...(ice&&m.direct?{waitIce:true}:{})})
        }else{
          const target=rooms.get(m.key)
          if(target&&target.mode===m.mode&&target.build===m.build&&typeof m.resume==='string'&&target.owner.ticket===m.resume){
            const old=target.owner
            clearTimeout(target.away);target.away=null
            room=target;room.owner=s;id=0
            room.updated=Date.now()
            s.ticket=randomBytes(24).toString('hex')
            old.terminate()
            clearTimeout(deadline)
            return send(s,{returned:true,ticket:s.ticket,epoch:room.epoch,guests:[...room.guests.keys()]})
          }
          if(!target||target.mode!==m.mode||target.owner.readyState!==1)return s.close(4011)
          if(target.build!==m.build)return s.close(4013)
          const prior=typeof m.resume==='string'&&[...target.guests].find(([,guest])=>guest.ticket===m.resume)
          if(m.resume&&!prior)return s.close(4015)
          if(!prior&&target.guests.size>=9)return s.close(4012)
          if(prior||m.recover===true)s.ticket=randomBytes(24).toString('hex')
          s.eligible=m.handoff===true
          room=target
          id=prior?prior[0]:room.next++
          room.guests.set(id,s)
          if(prior){
            prior[1].terminate()
            send(s,{recovered:true,epoch:room.epoch,ticket:s.ticket})
            send(room.owner,{from:id,relay:true})
          }else{
            send(s,{accepted:true,ticket:s.ticket,...(ice&&m.direct?{waitIce:true}:{}),...(room.epoch?{epoch:room.epoch}:{})})
            send(room.owner,{joined:id})
          }
        }
        clearTimeout(deadline)
        const back=ice&&m.direct===true&&credentials.take(who)
        if(back)setTimeout(back,600000).unref()
        if(ice&&m.direct===true)(back?ice():Promise.resolve([])).then(servers=>send(s,{ice:servers})).catch(()=>send(s,{ice:[]}))
        return
      }
      if((m.epoch??0)!==room.epoch||id!==0&&room.guests.get(id)!==s)return
      if(id===0&&m.end===true){
        drop(room)
        room.ended=true
        for(const guest of room.guests.values())guest.close(4016)
        return s.close(4016)
      }
      if(id===0&&m.saved){
        const {seats,round,score}=m.saved
        if(!Array.isArray(seats)||seats.length<2||seats.length>10||seats.length%2||
          room.mode==='quickdraw'&&seats.length!==10||!seats.includes(0)||
          seats.some((n,j)=>n!==null&&(!Number.isSafeInteger(n)||n<0||n>=room.next||seats.indexOf(n)!==j))||
          !Number.isSafeInteger(round)||round<1||round>1000000||!Array.isArray(score)||score.length!==2||
          !score.every(n=>Number.isInteger(n)&&n>=0&&n<=10))return s.close(4010)
        room.saved={seats,round,score}
        room.updated=Date.now()
        return
      }
      const target=id===0?room.guests.get(m.to):room.owner
      if(!target)return
      const from=id
      if(m.signal){
        if(++signals>(id===0?128:4)||typeof m.signal!=='string'||m.signal.length>12000)return s.close(4010)
        send(target,{from,signal:m.signal})
      }else if(m.relay===true)send(target,{from,relay:true})
      else if(typeof m.data==='string'&&m.data.length<=(id===0?56000:1024)){
        send(target,{from,data:m.data,frame:m.frame===true})
      }else s.close(4010)
    })
  })
  const health=setInterval(()=>{
    for(const room of rooms.values()){
      if(room.guests.size)room.metAt=Date.now()
      else if(Date.now()-room.metAt>alone){room.saved=null;room.owner.lapsed=true;room.owner.close(4011);continue}
      if(room.saved&&Date.now()-room.updated>20000&&room.saved.seats.some(n=>n&&room.guests.get(n)?.eligible))
        {room.owner.lapsed=true;room.owner.terminate()}
    }
  },5000)
  const pulse=setInterval(()=>{
    for(const s of hub.clients){
      if(!s.alive){s.terminate();continue}
      s.alive=false
      if(s.readyState===1)s.ping()
    }
  },15000)
  return ()=>{
    if(report)clearInterval(report)
    clearInterval(health)
    clearInterval(pulse)
    for(const room of rooms.values()){room.saved=null;clearTimeout(room.away)}
    for(const s of hub.clients)s.close(1012)
    hub.close()
  }
}

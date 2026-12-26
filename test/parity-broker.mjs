// The real broker, for the game's parity test (game/test/parity).
import {createServer} from 'node:http'
import {once} from 'node:events'
import {servePeers} from '../peers.mjs'
export const origin='https://parity.test'
export async function broker(){
  const server=createServer().listen(0,'127.0.0.1')
  await once(server,'listening')
  const address='127.0.0.1:'+server.address().port,stop=servePeers(server,origin,address,null)
  return {url:'ws://'+address+'/v1/rooms',origin,close(){stop();server.close()}}
}

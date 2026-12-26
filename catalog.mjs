import {parseEnv} from 'node:util'
import {readdirSync, readFileSync} from 'node:fs'

export function listing(file, text) {
  const config = parseEnv(text)
  if (config.PUBLIC !== 'true') return null
  const {TITLE:title, MAP:map, MODE:mode, DESCRIPTION:description, COVER:cover} = config
  const port = Number(config.GAME_PORT)
  if (!/^[a-z0-9-]+\.env$/.test(file) ||
      ![title,map,mode,description].every(v => v?.trim() && v.length <= 240) ||
      !Number.isInteger(port) || port < 1024 || port > 65535 ||
      !/^local-[a-z0-9-]+\.(png|jpg|webp)$/.test(cover ?? '')) {
    throw Error('Invalid listing ' + file)
  }
  return {hideOffline:config.HIDE_OFFLINE==="true",id:file.slice(0,-4), title,map,mode,description,port,cover}
}

export function catalog() {
  return readdirSync('game/listings').filter(f => f.endsWith('.env'))
    .map(f => listing(f,readFileSync('game/listings/'+f,'utf8'))).filter(Boolean)
}

export async function probe(port) {
  try {
    const res = await fetch('http://127.0.0.1:'+port+'/community/status',
      {redirect:'error',signal:AbortSignal.timeout(1200)})
    if (!res.ok) return null
    const {listed,players,capacity,active} = await res.json()
    if (listed !== true) return {hidden:true}
    if (Number.isInteger(players) && Number.isInteger(capacity) &&
        players >= 0 && capacity >= players && capacity >= 2 && capacity <= 10 &&
        typeof active === 'boolean') return {players,capacity,active}
  } catch { /* Allow individual hosts to be offline. */ }
  return null
}

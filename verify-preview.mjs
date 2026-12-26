// The read-only preview must not expose private routes. Start it with npm run preview first.
import assert from 'node:assert/strict'
const url='http://127.0.0.1:8090'
assert.equal((await fetch(url+'/')).status,200)
for(const path of ['/api/rooms','/auth/me','/.env','/community/status','/app.js'])assert.equal((await fetch(url+path)).status,404,path)
console.log('Preview isolation passed')

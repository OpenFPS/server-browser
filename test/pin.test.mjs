import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {game} from '../game/pages/project.js'
test('license files match the pinned game',()=>{
  for(const file of ['LICENSE','LICENSING.md'])
    assert.equal(readFileSync(file,'utf8'),readFileSync('game/'+file,'utf8'),'Copy '+file+' from game/')
})
test('the submodule comes from the official game repository',()=>{
  assert.match(readFileSync('.gitmodules','utf8'),new RegExp('^\\s*url = https://github\\.com/'+game+'\\.git$','m'))
})

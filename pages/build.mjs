// Builds openfps.gg: the pinned game from game/, plus the server browser on top.
import {execFileSync} from 'node:child_process'
import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {buildGame,buildShared,read as fromGame} from '../game/pages/game.mjs'
import {publicOrigin} from '../game/pages/live.js'
import {project} from '../game/pages/policy.js'
import * as names from '../game/pages/project.js'
import {pending,seal} from '../game/pages/releases.mjs'
import {names as fill} from './html.mjs'
const name=process.env.GITHUB_REPOSITORY||names.browser
const sha=process.env.GITHUB_SHA||'0'.repeat(40)
const site=project(name)
if(existsSync('CNAME')||existsSync('pages/CNAME'))throw Error('Set the domain in the repository settings')
function read(path){
  if(!lstatSync(path).isFile())throw Error('Expected a regular file at '+path)
  return readFileSync(path)
}
// Browser modules import the shared rules from the pinned game. Published, they sit side by side.
const flat=path=>read(path).toString().replaceAll("'../game/pages/","'./").replaceAll("'../game/runtime/public/","'./")
const solo=!process.argv.includes('--directory-only')
const live=solo&&process.argv.includes('--local-live')?'local':
  solo&&process.env.LIVE_MATCHES==='true'&&name.toLowerCase()===names.browser.toLowerCase()?'public':'off'
// Always create a new artifact. Never publish a checkout or an old build directory.
mkdirSync('dist',{recursive:true})
const out=mkdtempSync('dist/site-')
if(solo)buildGame(out,{live,sha})
else buildShared(out,live)
let page=fill(read('pages/index.html'))
if(live!=='off')page=page.replace('connect-src ','connect-src '+(live==='local'?'http://127.0.0.1:8093':publicOrigin)+' ')
writeFileSync(out+'/index.html',page)
for(const file of ['site.js','forks.js','rank.js'])writeFileSync(out+'/'+pending+'/'+file,flat('pages/'+file))
writeFileSync(out+'/'+pending+'/markdown.js',fromGame('runtime/public/markdown.js'))
writeFileSync(out+'/'+pending+'/site.css',read('pages/site.css'))
writeFileSync(out+'/'+pending+'/style.css',Buffer.concat([read('public/style.css'),fromGame('runtime/public/classic.css')]))
writeFileSync(out+'/release.json',JSON.stringify({public:false}))
const game={name:names.game,sha:execFileSync('git',['-C','game','rev-parse','HEAD'],{encoding:'utf8'}).trim()}
writeFileSync(out+'/directory.json',JSON.stringify({name,sha,game,release:null,solo}))
seal(out)
writeFileSync('dist/current',out)
console.log('Pages artifact:',out,site)
if(process.env.GITHUB_OUTPUT)writeFileSync(process.env.GITHUB_OUTPUT,'path='+out+'\n',{flag:'a'})

// Sign in, vote, star and browse the lists in a real browser, with a stand-in for GitHub.
// Needs npm run build:live, and ports 8091 and 8093.
import {createServer} from 'node:http'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import * as playwright from 'playwright-core'
import {community,store} from './community.mjs'
import {preview} from './live-preview.mjs'
const name=process.env.PAGES_BROWSER||'chromium',site='http://127.0.0.1:8091',self='http://127.0.0.1:8093',sha='1'.repeat(40)
const game=(maker,title)=>({public:true,kind:'mod-v1',name:maker+'/game',sha,digest:'c'.repeat(64),stars:0,info:{name:title,version:'1.0.0',description:'',uses:[]}})
const releases=[game('anna','Gun game'),game('ben','Gun game'),game('carl','Dull game'),game('dora','Removed game'),game('tester','My own')]
const ratings=store()
for(let k=100;k<220;k++)ratings.rate(k,'carl/game',{vote:k<120?1:-1})
for(let k=100;k<110;k++)ratings.rate(k,'ben/game',{vote:k<108?1:-1,star:Number(k<105)})
ratings.remove('dora/game','Test')
const take=community({ratings,app:{id:'client',secret:'x'},site,self,github:self,listed:()=>new Set(releases.map(r=>r.name)),
  send:async url=>url.includes('access_token')?{access_token:'t'}:{id:7,login:'Tester',type:'User',created_at:'2020-01-01T00:00:00Z'}})
const api=createServer((req,res)=>{
  if(take(req,res))return
  const url=new URL(req.url,self)
  // GitHub's own page would ask here.
  if(url.pathname==='/login/oauth/authorize'){res.writeHead(303,{Location:url.searchParams.get('redirect_uri')+'?'+new URLSearchParams({code:'c',state:url.searchParams.get('state')})});return res.end()}
  res.setHeader('Access-Control-Allow-Origin',site);res.setHeader('Content-Type','application/json')
  res.end(JSON.stringify(url.searchParams.has('catalog')?{version:1,failed:0,releases}:{version:1,rooms:[]}))
}).listen(8093,'127.0.0.1')
await once(api,'listening')
const web=preview();let b
try{
  b=await playwright[name].launch()
  const p=await b.newPage({viewport:{width:1160,height:800}}),errors=[]
  let step='opening'
  p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message+' (after '+step+')'))
  // A local page asks GitHub itself. Answer like the match host's catalog.
  await p.route('https://api.github.com/**',r=>r.fulfill({headers:{'access-control-allow-origin':'*'},json:r.request().url().includes('/forks?')?
    releases.map(({name})=>({fork:true,has_pages:true,full_name:name,default_branch:'main'})):{commit:{sha}}}))
  await p.route(/^https:\/\/\w+\.github\.io\/game\/release\.json$/,r=>r.fulfill({headers:{'access-control-allow-origin':'*'},
    json:releases.find(x=>x.name.startsWith(new URL(r.request().url()).hostname.split('.')[0]+'/'))}))
  const row=id=>p.locator('[data-room="'+id+'"]'),order=()=>p.locator('#games article').evaluateAll(all=>all.map(a=>a.dataset.room))
  const shot=what=>process.env.SHOTS&&p.screenshot({path:process.env.SHOTS+'/'+name+'-ratings-'+what+'.png'})
  await p.goto(site);await row('anna/game').waitFor();await p.locator('#lists').waitFor()
  assert.match(await row('ben/game').textContent(),/Gun game.*by ben · 80% of 10 votes · ★ 5/s);assert.match(await row('anna/game').textContent(),/by anna · No votes yet/)
  // Disliked by most, and removed.
  assert.equal(await row('carl/game').count(),0);assert.equal(await row('dora/game').count(),0)
  await p.getByText('Show 1 low-rated game').click();assert.equal(await row('carl/game').count(),1);assert.equal(await row('dora/game').count(),0)
  await p.locator('#showPoor').click()
  assert.equal(await row('classic').locator('.up').isVisible(),false)
  for(const width of [1160,390,320]){await p.setViewportSize({width,height:800});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'too wide at '+width);await shot(width)}
  await p.setViewportSize({width:1160,height:800})
  // Voting asks to sign in first, and comes back signed in.
  await row('anna/game').locator('.up').click();await p.locator('#signIn[open]').waitFor();await shot('sign-in')
  await p.click('#github');await p.getByText('Signed in as Tester').waitFor();assert.equal(p.url(),site+'/')
  await row('anna/game').locator('.up').click();await row('anna/game').getByText('100% of 1 vote').waitFor()
  assert.equal(await row('anna/game').locator('.up').getAttribute('aria-pressed'),'true')
  await row('anna/game').locator('.star').click();await row('anna/game').getByText('★ 1').waitFor()
  await p.locator('[data-list=week]').click();assert.deepEqual(await order(),['ben/game','anna/game']);await shot('week')
  await p.locator('[data-list=stars]').click();assert.deepEqual(await order(),['ben/game','anna/game'])
  await row('ben/game').locator('.down').click();await row('ben/game').getByText('73% of 11').waitFor()
  await row('ben/game').locator('.down').click();await row('ben/game').getByText('80% of 10').waitFor()
  await p.locator('[data-list=""]').click()
  await row('tester/game').locator('.up').click();await p.getByText('You cannot rate your own game.').waitFor();await p.keyboard.press('Escape')
  step='voting'
  // Still there after a reload, and gone after signing out.
  await p.reload();await p.getByText('Signed in as Tester').waitFor();await row('anna/game').waitFor()
  assert.equal(await row('anna/game').locator('.up').getAttribute('aria-pressed'),'true')
  await p.getByText('Sign out').click();await p.getByText('Sign in with GitHub to vote').waitFor()
  step='signing out'
  await p.goto(site+'/?signin=new');await p.getByText('less than two weeks old').waitFor();assert.equal(p.url(),site+'/')
  // The reload below would cut off requests, which WebKit can report as errors. Let the list finish.
  await row('anna/game').waitFor()
  // A host without votes, or none at all: the page as it was.
  await p.route(self+'/v1/community',r=>r.fulfill({status:404,body:'{}',headers:{'access-control-allow-origin':site,'access-control-allow-credentials':'true'}}))
  step='the last reload'
  await p.reload();await row('anna/game').waitFor();assert.equal(await p.locator('#lists').isVisible(),false);assert.equal(await row('anna/game').locator('.up').isVisible(),false)
  assert.deepEqual(errors,[])
  console.log(name+': signed in, voted, starred and browsed the lists')
}finally{await b?.close();web.close();api.close();ratings.close()}

import {db} from './database.mjs'
import {init,recheck} from './releases.mjs'
const [, ,action,repo,sha]=process.argv
try {
  await init(db)
  if(action==='refresh')await recheck(db)
  else if(action==='approve'||action==='remove'){
    if(!/^\d+$/.test(repo)||!/^[a-f0-9]{40}$/.test(sha))throw Error('Provide repository ID and full SHA')
    const result=await db.query(action==='approve'?
      "UPDATE releases SET approved=$2 WHERE repo=$1 AND info->>'sha'=$2 AND checked>now()-interval '40 minutes'":
      "DELETE FROM releases WHERE repo=$1 AND info->>'sha'=$2",[repo,sha])
    if(!result.rowCount)throw Error('Release missing, changed or stale')
  }else if(action)throw Error('Expected refresh, approve or remove')
  for(const {info,approved} of (await db.query('SELECT info,approved FROM releases')).rows)
    console.log(info.repo,info.name,info.version,info.sha,approved?'approved':'pending')
}finally{await db.end()}

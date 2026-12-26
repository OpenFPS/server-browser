import {inspect} from './github.mjs'

export async function init(db){
  await db.query(`CREATE TABLE IF NOT EXISTS releases(
    repo bigint PRIMARY KEY, owner bigint NOT NULL, info jsonb NOT NULL,
    approved text, checked timestamptz NOT NULL DEFAULT now())`)
}

export async function submit(db,owner,name,read){
  const info=await inspect(name,owner,read)
  await db.query(`INSERT INTO releases(repo,owner,info) VALUES ($1,$2,$3)
    ON CONFLICT(repo) DO UPDATE SET info=excluded.info, owner=excluded.owner,checked=now(),
    approved=CASE WHEN releases.owner=excluded.owner AND releases.info->>'sha'=excluded.info->>'sha'
      AND releases.info->>'name'=excluded.info->>'name' THEN releases.approved END`,
    [info.repo,owner,info])
  return info
}

export async function recheck(db,read){
  const {rows}=await db.query('SELECT repo,owner,info FROM releases ORDER BY checked LIMIT 10')
  for(const row of rows){
    const {repo,info,owner}=row
    try{
      const fresh=await inspect(info.name,Number(owner),read)
      if(String(fresh.repo)!==String(repo))throw Error('Repository changed')
      await db.query(`UPDATE releases SET info=$1,checked=now(),
        approved=CASE WHEN approved=$2 THEN approved END WHERE repo=$3 AND info=$4 AND owner=$5`,
        [fresh,fresh.sha,repo,info,owner])
    }catch{
      await db.query('UPDATE releases SET approved=NULL,checked=now() WHERE repo=$1 AND info=$2 AND owner=$3',[repo,info,owner])
    }
  }
}
export async function published(db){
  return (await db.query(`SELECT info FROM releases WHERE approved=info->>'sha'
    AND checked>now()-interval '40 minutes' ORDER BY (info->>'stars')::int DESC`)).rows.map(r=>r.info)
}

import pg from 'pg'
export const db = new pg.Pool({host:'127.0.0.1',port:55432,user:'directory',
  database:'directory',password:process.env.DB_PASSWORD,connectionTimeoutMillis:2000})
db.on('error',e => console.error(e.message))

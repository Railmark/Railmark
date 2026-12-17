// This script creates an in-memory instance and never accepts a database URL.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { readdirSync, readFileSync } from 'node:fs'

const require = createRequire(resolve(process.argv[2] || '.', 'package.json'))
const { PGlite } = require('@electric-sql/pglite')
const db = new PGlite()
const sql = (file) => readFileSync(file, 'utf8')

try {
  await db.exec(`
    create role authenticated;
    create role anon;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create publication supabase_realtime;
    grant usage on schema auth to authenticated;
    alter default privileges in schema public grant select,insert,update,delete on tables to authenticated;
    alter default privileges in schema public grant usage,select on sequences to authenticated;
  `)
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    if (file.startsWith('202612160002')) await db.exec(sql('tests/postgres/legacy.sql'))
    await db.exec(sql('supabase/migrations/' + file))
    console.log(file, 'OK')
  }
  await db.exec(sql('tests/postgres/acceptance.sql').split("select workspace_command(1,3,'s'")[0])
  const uid = n => '00000000-0000-0000-0000-00000000000' + n
  const as = n => db.exec("set request.jwt.claim.sub='" + uid(n) + "'")
  const rpc = async (n, rid, cmd=null, team=1) => (await db.query(
    'select discussion($1,$2,$3,$4) as result',[team,uid(n),rid,cmd])).rows[0].result
  const msg = {id:crypto.randomUUID(),body:'退款最多三次？',authorId:1,mentions:[]}
  await rpc(2,1,msg)
  await rpc(2,1,msg)
  const rows = await rpc(2,1)
  assert.equal(rows.length,1)
  assert.equal(rows[0].authorId,5)
  assert.equal(rows[0].body,msg.body)
  await assert.rejects(rpc(2,1,{...msg,body:'another'}))
  await assert.rejects(rpc(1,1,msg))
  await assert.rejects(rpc(2,1,null,2))
  await assert.rejects(db.exec("delete from requirement_comments"))
  await as(3)
  await assert.rejects(rpc(3,1))
  assert.equal((await db.query("select * from requirement_comments")).rows.length,0)
  console.log('C1 persisted, idempotent, scoped to authenticated human')
} finally { await db.close() }

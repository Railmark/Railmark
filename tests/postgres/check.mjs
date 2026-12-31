// This script creates an in-memory instance and never accepts a database URL.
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
  const acceptance = sql('tests/postgres/acceptance.sql')
  const signed = acceptance.indexOf("set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';\nselect workspace_command(1,7,'continue'")
  const departure = acceptance.indexOf("select workspace_command(1,16,'leave'")
  await db.exec(acceptance.slice(0, signed))
  await db.exec(sql('tests/postgres/collab-restart.sql'))
  await db.exec(acceptance.slice(signed, departure))
  await db.exec(sql('tests/postgres/collab-ledger.sql'))
  await db.exec(sql('tests/postgres/collab-discussion.sql'))
  await db.exec(sql('tests/postgres/collab-room.sql'))
  await db.exec(sql('tests/postgres/collab-interventions.sql'))
  await db.exec(sql('tests/postgres/collab-files.sql'))
  for (const name of ['dispatch', 'collab-nodes', 'collab-approval-guard', 'collab-state-receipts', 'inbox-approvals']) {
    await db.exec('begin')
    await db.exec(sql('tests/postgres/' + name + '.sql'))
    await db.exec('rollback')
  }
  await db.exec(sql('tests/postgres/collab-delivery-approval.sql'))
  await db.exec(sql('tests/postgres/collab-reuse.sql'))
  await db.exec(sql('tests/postgres/collab-human-output.sql'))
  await db.exec(sql('tests/postgres/collab-active.sql'))
  await db.exec(acceptance.slice(departure))
  await db.exec(sql('tests/postgres/git-remote.sql'))
  await db.exec(sql('tests/postgres/requirement-document.sql'))
  await db.exec(sql('tests/postgres/pool-schedule.sql'))
  console.log('Planning, roles, handoff and isolation passed')
} catch (error) {
  console.error(error.message, error.detail, error.position, error.where)
  process.exitCode = 1
} finally {
  await db.close()
}

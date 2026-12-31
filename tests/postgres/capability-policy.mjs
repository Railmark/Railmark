// This script creates an in-memory instance and never accepts a database URL.
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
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
  const migrations = readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()
  const feature = migrations.indexOf('202612310100_bot_capability_policy.sql')
  assert(feature > 0)
  for (const file of migrations.slice(0, feature)) {
    if (file.startsWith('202612160002')) await db.exec(sql('tests/postgres/legacy.sql'))
    await db.exec(sql('supabase/migrations/' + file))
  }
  const start = sql('tests/postgres/acceptance.sql').split("select workspace_command(1,null,'r'")[0]
  await db.exec(start)
  await db.exec('reset role')
  const before = async () => (await db.query(`select
    pg_get_functiondef('private.collab_node_policy(bigint,jsonb,jsonb)'::regprocedure) as policy,
    pg_get_functiondef('public.workflow_current_receipts(bigint,text)'::regprocedure) as receipts,
    (select bot_config from public.team_actors where team_id=1 and id=2) as bot,
    to_regclass('private.capability_assertions') is null as no_verdicts`)).rows[0]
  const original = await before()
  assert.equal(original.no_verdicts, true)
  // Exercise a rolled-back upgrade on a pre-existing team, then reapply it.
  await db.exec('begin')
  for (const file of migrations.slice(feature, feature + 2)) await db.exec(sql('supabase/migrations/' + file))
  await db.exec(sql('tests/postgres/capability-policy.sql'))
  assert.equal((await before()).no_verdicts, false)
  await db.exec('rollback')
  assert.deepEqual(await before(), original)
  for (const file of migrations.slice(feature)) await db.exec(sql('supabase/migrations/' + file))
  await db.exec(sql('tests/postgres/capability-policy.sql'))
  console.log('Existing team, Bot and node policies, migration rollback and reapplication passed')
} finally {
  await db.close()
}

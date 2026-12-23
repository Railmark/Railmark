// Real multi-connection PostgreSQL concurrency test for Phase 1-B-F2.
// Spins up an isolated temporary PG cluster (initdb/postgres) OR uses RAILMARK_TEST_PG_URL (never prod).
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const psqlBin = process.env.PSQL_BIN || 'psql'
const initdbBin = process.env.INITDB_BIN || 'initdb'
const postgresBin = process.env.POSTGRES_BIN || 'postgres'
const useExternal = Boolean(process.env.RAILMARK_TEST_PG_URL)

function runPsql(connArgs, sqlText) {
  return new Promise((resolve) => {
    const proc = spawn(psqlBin, [...connArgs, '-v', 'ON_ERROR_STOP=1', '-At', '-q'], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = '', err = ''
    proc.stdout.on('data', (d) => { out += d })
    proc.stderr.on('data', (d) => { err += d })
    proc.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }))
    proc.stdin.end(sqlText)
  })
}

const uid = (n) => '00000000-0000-0000-0000-00000000000' + n
let dataDir = ''
let pgProc = null
let connArgs = []

try {
  if (useExternal) {
    connArgs = [process.env.RAILMARK_TEST_PG_URL]
  } else {
    dataDir = mkdtempSync(join(tmpdir(), 'railmark-pg-conc-'))
    const port = 55400 + Math.floor(Math.random() * 500)
    execFileSync(initdbBin, ['-D', dataDir, '-U', 'postgres', '--auth=trust', '--encoding=UTF8'], { stdio: 'ignore' })
    pgProc = spawn(postgresBin, ['-D', dataDir, '-k', dataDir, '-h', '', '-p', String(port)], { stdio: 'ignore' })
    connArgs = ['-h', dataDir, '-p', String(port), '-U', 'postgres', '-d', 'postgres']
    for (let i = 0; i < 40; i++) {
      const probe = await runPsql(connArgs, 'select 1;')
      if (probe.code === 0) break
      await new Promise((r) => setTimeout(r, 150))
    }
  }

  // Bootstrap roles, auth shim, migrations, and fixture.
  let bootstrap = `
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
  `
  const rBoot = await runPsql(connArgs, bootstrap)
  assert.equal(rBoot.code, 0, rBoot.err)

  for (const file of readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()) {
    if (file.startsWith('202612160002')) {
      const rLeg = await runPsql(connArgs, readFileSync('tests/postgres/legacy.sql', 'utf8'))
      assert.equal(rLeg.code, 0, 'legacy.sql: ' + rLeg.err)
    }
    const rMig = await runPsql(connArgs, readFileSync('supabase/migrations/' + file, 'utf8'))
    assert.equal(rMig.code, 0, file + ': ' + rMig.err)
  }
  const rFix = await runPsql(connArgs, readFileSync('tests/postgres/acceptance.sql', 'utf8').split("select workspace_command(1,3,'s'")[0])
  assert.equal(rFix.code, 0, 'fixture: ' + rFix.err)

  // Seed requirement + initial workflow record rev 1.
  const rSeed = await runPsql(connArgs, `
    set role authenticated;
    set request.jwt.claim.sub='${uid(1)}';
    select public.workflow_draft_save(1, 'req:1', 0, '{"schemaVersion":1,"policy":{"workflow":"signed"}}');
  `)
  assert.equal(rSeed.code, 0, rSeed.err)

  // 1. TRUE parallel CAS draft save race on expected=1 (2 separate connections).
  const [casA, casB] = await Promise.all([
    runPsql(connArgs, `set role authenticated; set request.jwt.claim.sub='${uid(1)}'; select public.workflow_draft_save(1,'req:1',1,'{"schemaVersion":1,"policy":{"workflow":"light"}}');`),
    runPsql(connArgs, `set role authenticated; set request.jwt.claim.sub='${uid(2)}'; select public.workflow_draft_save(1,'req:1',1,'{"schemaVersion":1,"policy":{"workflow":"full"}}');`),
  ])
  const casWins = [casA, casB].filter((r) => r.code === 0)
  const casLosses = [casA, casB].filter((r) => r.code !== 0)
  assert.equal(casWins.length, 1, 'Exactly one concurrent CAS writer must win')
  assert.equal(casLosses.length, 1, 'Exactly one concurrent CAS writer must lose')
  assert.match(casLosses[0].err, /CAS_CONFLICT/)

  // 2. TRUE parallel lease acquire race on expected=2 (2 separate accounts simultaneously).
  const [lA, lB] = await Promise.all([
    runPsql(connArgs, `set role authenticated; set request.jwt.claim.sub='${uid(1)}'; select public.workflow_lease_acquire(1,'req:1',2,'{"schemaVersion":1,"policy":{"workflow":"signed"},"job":{"id":"job-a","status":"queued","at":"t","label":"a"}}','job-a',60);`),
    runPsql(connArgs, `set role authenticated; set request.jwt.claim.sub='${uid(2)}'; select public.workflow_lease_acquire(1,'req:1',2,'{"schemaVersion":1,"policy":{"workflow":"signed"},"job":{"id":"job-b","status":"queued","at":"t","label":"b"}}','job-b',60);`),
  ])
  const lWins = [lA, lB].filter((r) => r.code === 0)
  const lLosses = [lA, lB].filter((r) => r.code !== 0)
  assert.equal(lWins.length, 1, 'Exactly one concurrent lease acquirer must win')
  assert.equal(lLosses.length, 1, 'Exactly one concurrent lease acquirer must lose')
  assert.match(lLosses[0].err, /CAS_CONFLICT|LEASE_ACTIVE/)

  // 3. TRUE parallel lease takeover after expiry (2 connections, same expired lease).
  await runPsql(connArgs, `update public.workflow_records set lease_expires_at = now() - interval '1 second' where team_id=1 and record_key='req:1';`)
  const [tA, tB] = await Promise.all([
    runPsql(connArgs, `set role authenticated; set request.jwt.claim.sub='${uid(1)}'; select public.workflow_lease_acquire(1,'req:1',3,'{"schemaVersion":1,"policy":{"workflow":"signed"},"job":{"id":"take-a","status":"queued","at":"t","label":"a"}}','take-a',60);`),
    runPsql(connArgs, `set role authenticated; set request.jwt.claim.sub='${uid(2)}'; select public.workflow_lease_acquire(1,'req:1',3,'{"schemaVersion":1,"policy":{"workflow":"signed"},"job":{"id":"take-b","status":"queued","at":"t","label":"b"}}','take-b',60);`),
  ])
  const tWins = [tA, tB].filter((r) => r.code === 0)
  const tLosses = [tA, tB].filter((r) => r.code !== 0)
  assert.equal(tWins.length, 1, 'Exactly one concurrent takeover must win')
  assert.equal(tLosses.length, 1, 'Exactly one concurrent takeover must lose')
  const winnerData = JSON.parse(tWins[0].out)
  const winnerUser = tA.code === 0 ? uid(1) : uid(2)
  const loserUser = tA.code === 0 ? uid(2) : uid(1)

  // 4. TRUE parallel depart (member revocation) vs winner lease renew / draft write.
  const departUser = winnerUser === uid(2) ? 5 : null
  if (departUser) {
    // Hold teams lock briefly in tx 1 during depart; tx 2 (renew) waits and sees revoked access!
    const [dRes, rRes] = await Promise.all([
      runPsql(connArgs, `
        begin;
        set local role authenticated;
        set local request.jwt.claim.sub='${uid(1)}';
        select workspace_command(1, 3, 'conc-depart', '{"kind":"depart","actorId":5,"replacementId":1,"date":"2027-01-05","transferAssignments":false}');
        select pg_sleep(0.25);
        commit;
      `),
      runPsql(connArgs, `
        select pg_sleep(0.05);
        set role authenticated;
        set request.jwt.claim.sub='${winnerUser}';
        select public.workflow_lease_renew(1,'req:1','${winnerData.leaseId}','${winnerData.leaseToken}',60);
      `),
    ])
    assert.equal(dRes.code, 0, dRes.err)
    assert.notEqual(rRes.code, 0, 'Revoked member renew racing with depart must fail')
    assert.match(rRes.err, /TEAM_ACCESS_REVOKED/)
  } else {
    // Ensure member 2 is revoked even if user 1 won takeover, and verify authz blocks member 2.
    await runPsql(connArgs, `
      set role authenticated;
      set request.jwt.claim.sub='${uid(2)}';
      select public.workflow_lease_renew(1,'req:1','${winnerData.leaseId}','${winnerData.leaseToken}',60);
    `).then((r) => assert.match(r.err, /LEASE_OWNER_MISMATCH/))
    const [dRes, cRes] = await Promise.all([
      runPsql(connArgs, `
        begin;
        set local role authenticated;
        set local request.jwt.claim.sub='${uid(1)}';
        select workspace_command(1, 3, 'conc-depart-2', '{"kind":"depart","actorId":5,"replacementId":1,"date":"2027-01-05","transferAssignments":false}');
        select pg_sleep(0.25);
        commit;
      `),
      runPsql(connArgs, `
        select pg_sleep(0.05);
        set role authenticated;
        set request.jwt.claim.sub='${loserUser}';
        select public.workflow_draft_save(1,'req:1',4,'{"schemaVersion":1,"policy":{"workflow":"light"}}');
      `),
    ])
    assert.equal(dRes.code, 0, dRes.err)
    assert.notEqual(cRes.code, 0, cRes.out)
    assert.match(cRes.err, /TEAM_ACCESS_REVOKED/)
    const postRead = await runPsql(connArgs, `
      set role authenticated;
      set request.jwt.claim.sub='${loserUser}';
      select public.workflow_record_read(1,'req:1',true);
    `)
    assert.notEqual(postRead.code, 0)
    assert.match(postRead.err, /TEAM_ACCESS_REVOKED/)
  }

  // A complete and an interrupt from the same authorized session cannot both
  // terminate the last lease, even though both callers own the same credential.
  const scoped = `set role authenticated; set request.jwt.claim.sub='${uid(1)}';`
  const expire = await runPsql(connArgs, "update public.workflow_records set lease_expires_at=now()-interval '1 second' where team_id=1 and record_key='req:1';")
  assert.equal(expire.code, 0, expire.err)
  const final = await runPsql(connArgs, `${scoped} select public.workflow_lease_acquire(1,'req:1',4,'{"schemaVersion":1,"policy":{},"job":{"id":"finish","status":"queued","at":"t","label":"终结"}}','finish',60);`)
  assert.equal(final.code, 0, final.err)
  const { leaseId, leaseToken, revision } = JSON.parse(final.out)
  const endings = [
    ['complete', '{"schemaVersion":1,"policy":{}}'],
    ['interrupt', '{"schemaVersion":1,"policy":{},"job":{"id":"finish","status":"interrupted","at":"t","label":"中断"}}'],
  ]
  const attempts = await Promise.all(endings.map(([action, body]) => runPsql(connArgs,
    `${scoped} select public.workflow_lease_commit(1,'req:1',${revision},'${body}','${leaseId}','${leaseToken}','${action}',60);`)))
  assert.equal(attempts.filter(x => x.code === 0).length, 1)
  assert.match(attempts.find(x => x.code !== 0).err, /CAS_CONFLICT/)
  const verified = await runPsql(connArgs, `${scoped} select public.workflow_record_read(1,'req:1',false);`)
  assert.equal(JSON.parse(verified.out).revision, revision + 1)
  assert.equal(JSON.parse(verified.out).locked, false)
  console.log('Phase 1-B-F2 real PostgreSQL multi-connection concurrency checks passed')
} finally {
  if (pgProc) {
    pgProc.kill('SIGTERM')
    await new Promise((r) => pgProc.once('close', r))
  }
  if (dataDir) rmSync(dataDir, { recursive: true, force: true })
}

/**
 * Rehearse the full, pinned migration sequence in one disposable PostgreSQL 17
 * database using existing, public, observed-schema fixtures. No live URL,
 * credentials, customer records, Supabase restore or authorization changes.
 * This is a prerequisite, NOT proof of equivalence with the live catalogue.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { installAtomicReviewFixture, seedAtomicReviewFixture, ids, id, read, criteria, review } from '../decision-integrity/atomic-review-fixture.mjs';
import { artifact } from '../decision-integrity/invoice-duplicate-enforcement-fixture.mjs';
import { persistInvoiceCase } from '../../scripts/capture-invoice-case.mjs';

const url = new URL(process.env.PETRAPLAN_TEST_DATABASE_URL ?? 'invalid:');
assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname) && url.pathname === '/petraplan_test',
  'Hosted migration rehearsal requires a disposable local petraplan_test database');
const manifest = JSON.parse(await readFile(new URL('../../scripts/verification/hosted-schema-manifest.json', import.meta.url), 'utf8'));
const pool = new pg.Pool({connectionString:url.href, max:2, statement_timeout:15000});
const adapt = client => ({query:(...args)=>client.query(...args),exec:sql=>client.query(sql)});
const migration = path => readFile(new URL('../../'+path,import.meta.url));
const newTables = ['bridge_invoice_evidence','invoice_exception_requests','invoice_exception_decisions','trusted_evidence_sources','source_verification_records','semantic_evidence_assessments','evidence_withdrawals','invoice_duplicate_decisions'];
const functions = ['bridge_capture_invoice_case','bridge_commit_review','bridge_release_case','bridge_revoke_case','bridge_current_release','bridge_claims_basis','bridge_claims_after_validation','bridge_check_invoice_exception','bridge_request_invoice_exception','bridge_decide_invoice_exception','bridge_invoice_duplicate_row','bridge_invoice_duplicate_candidates','bridge_invoice_duplicate_review_basis','bridge_decide_invoice_duplicates','bridge_check_invoice_duplicate_release','bridge_capture_invoice_case_without_duplicate_lock','bridge_release_case_without_duplicate_guard','bridge_record_source_verification','bridge_assess_verified_evidence','bridge_withdraw_evidence','bridge_check_verified_evidence'];
const privateFunctions = new Set(['bridge_capture_invoice_case_without_duplicate_lock','bridge_release_case_without_duplicate_guard']);
const triggers = [
 ['release_status_history','release_status_history_append_only'],['release_status_history','release_status_history_no_truncate'],['release_status_history','release_status_history_guard'],['release_status_history','release_status_history_audit'],
 ['bridge_invoice_evidence','invoice_evidence_append_only'],['bridge_invoice_evidence','invoice_evidence_no_truncate'],['invoice_exception_requests','exception_requests_immutable'],['invoice_exception_decisions','exception_decisions_immutable'],
 ['invoice_duplicate_decisions','duplicate_decisions_immutable'],['invoice_duplicate_decisions','duplicate_decisions_no_truncate'],['release_certificates','zzzz_invoice_duplicate_certificate'],
 ...['records','ingestion_logs','validation_results','bridge_invoice_evidence'].map(table=>[table,'aaa_invoice_corpus_lock'])
];

test('all ten pinned future migrations share one transaction and preserve the original fixture', async t => {
  const client=await pool.connect(),db=adapt(client);
  try {
    assert.match((await db.query('show server_version')).rows[0].server_version,/^17\./);
    await db.exec('drop schema public cascade; drop schema if exists auth cascade; drop schema if exists extensions cascade; create schema public;');
    await installAtomicReviewFixture(db,{applyPendingMigrations:false});
    // Reproduce prerequisite objects using the existing fixture convention.
    // These are pre-existing in the live history; this is never run there.
    await db.exec(await read('../../supabase/migrations/20261006121534_semantic_rule_governance.sql'));
    await db.exec('create schema extensions; create extension pgcrypto with schema extensions; grant usage on schema extensions to service_role;');
    const oldRelease = await read('../../supabase/migrations/20261002141136_chinch64_claim_freshness_guard.sql');
    const start = oldRelease.indexOf('create or replace function public.bridge_release_case(');
    assert.ok(start>=0);
    await db.exec(oldRelease.slice(start));
    await db.exec(`create table public.resolution_actions (
      id uuid primary key default gen_random_uuid(), conflict_id uuid not null references public.conflicts(id),
      action_type text not null, action_payload jsonb not null, actor_type text not null,
      actor_id text not null, reason text not null
    ); grant all on public.resolution_actions to service_role;`);
    const observed=JSON.parse(await read('../../docs/verification/2026-10-26-original-schema-observations.json'));
    const truth=observed.triggers.find(x=>x.function==='enforce_release_truth_gate');
    await db.exec(truth.body);
    await db.exec(truth.definition);
    await seedAtomicReviewFixture(db);
    const original = (await db.query('select id,ingestion_log_id,title,meaning from public.records where id=$1',[ids.record])).rows;
    assert.equal(original.length,1);
    // Keep every migration in the pinned manifest's chronological order and
    // verify the actual committed Git blob content before applying it.
    const pinned=manifest.migrationCandidates.map(x=>x.path);
    assert.equal(pinned.length,10);
    assert.equal(new Set(pinned).size,pinned.length);
    assert.deepEqual(pinned,[...pinned].sort());
    for(const name of [
      '20261026161308_release_history_integrity_guard',
      '20261026162914_atomic_review_and_revocation',
      '20261110183407_candidate_validation_freshness'
    ]) assert.ok(pinned.includes('supabase/migrations/'+name+'.sql'),name+' must be rehearsed, not preinstalled by the fixture');
    await db.exec('begin');
    // Compare the actual PostgreSQL transaction identity, rather than a regex
    // which would also mistake PL/pgSQL function bodies for SQL transaction control.
    const currentXid=async()=> (await db.query('select pg_current_xact_id()::text as xid')).rows[0].xid;
    const xid=await currentXid();
    for(const entry of manifest.migrationCandidates){
      const sql=await migration(entry.path);
      const blob=createHash('sha1').update('blob '+sql.length+'\0').update(sql).digest('hex');
      assert.equal(blob,entry.gitBlobSha,entry.path);
      await db.exec(sql.toString('utf8'));
      assert.equal(await currentXid(),xid,entry.path+' ended or replaced the migration transaction');
      t.diagnostic('Installed '+entry.path.split('/').pop()+' in the same transaction');
    }
    // Validate the structural and preservation invariants before committing.
    assert.deepEqual((await db.query('select id,ingestion_log_id,title,meaning from public.records where id=$1',[ids.record])).rows,original);
    const roles=(await db.query('select can_approve_invoice_exception,can_adjudicate_invoice_duplicates from public.bridge_actor_roles where user_id=$1',[ids.actor])).rows[0];
    assert.deepEqual(roles,{can_approve_invoice_exception:false,can_adjudicate_invoice_duplicates:false});
    const tables=(await db.query("select relname,relrowsecurity from pg_class where relnamespace='public'::regnamespace and relname=any($1::text[])",[newTables])).rows;
    assert.equal(tables.length,newTables.length);
    assert.ok(tables.every(x=>x.relrowsecurity),'Every new evidence/decision table must have RLS');
    const acl=(await db.query(`select proname,has_function_privilege('anon',oid,'EXECUTE') anon,
      has_function_privilege('authenticated',oid,'EXECUTE') authenticated,
      has_function_privilege('service_role',oid,'EXECUTE') service
      from pg_proc where pronamespace='public'::regnamespace and proname=any($1::text[])`,[functions])).rows;
    assert.equal(acl.length,functions.length,'Every expected function exists with no unreviewed overload');
    for(const row of acl){
      assert.equal(row.anon,false,row.proname);
      assert.equal(row.authenticated,false,row.proname);
      assert.equal(row.service,!privateFunctions.has(row.proname),row.proname);
    }
    for(const [table,name] of triggers){
      const result=(await db.query(`select t.tgenabled from pg_trigger t join pg_class c on c.oid=t.tgrelid
        where c.relnamespace='public'::regnamespace and c.relname=$1 and t.tgname=$2 and not t.tgisinternal`,[table,name])).rows;
      assert.equal(result.length,1,name);
      assert.ok(['O','A'].includes(result[0].tgenabled),name);
    }
    assert.equal(await currentXid(),xid,'Structural checks must still run inside the original transaction');
    await db.exec('commit');
    // A brand new synthetic invoice enters the real original capture RPC.
    // Review alone cannot bypass the duplicate guard; explicit clearance is separate.
    const recordId=id(904);
    await db.exec('set role service_role');
    const captured=await persistInvoiceCase(db,{recordId,actorId:ids.actor},artifact('HOSTED-MIGRATION-REHEARSAL'));
    const basis=(await db.query('select public.bridge_claims_basis($1) b',[recordId])).rows[0].b;
    const session=(await review(db,{record:recordId,snapshot:captured.snapshot_id,validation:captured.validation_id,basis,criteria})).rows[0].result.review_session_id;
    const release=()=>db.query('select public.bridge_release_case($1,$2,$3,$4,$5,$6)',[recordId,captured.snapshot_id,captured.validation_id,session,ids.actor,'Isolated rehearsal']);
    await assert.rejects(release(),{code:'PT409'});
    const comparison=(await db.query('select public.bridge_invoice_duplicate_review_basis($1,$2,$3) b',[recordId,captured.snapshot_id,ids.actor])).rows[0].b;
    const assessment={contract:'invoice-duplicate-review-v1',target:comparison.read.target,status:'NO_MATCH_IN_SUPPORTED_CHECKS',findingCount:0,findings:[],coverage:{scanTruncated:false,findingsTruncated:false,unusableBasis:0,incompleteSignals:0,otherCasesRead:0}};
    await db.query('select public.bridge_decide_invoice_duplicates($1,$2,$3,$4,$5,$6,$7,$8,$9)',[recordId,captured.snapshot_id,ids.actor,comparison.corpusHash,'CLEAR','Explicit synthetic clearance','Fixture evidence',assessment,[]]);
    await release();
    const effective=(await db.query('select public.bridge_current_release($1) result',[recordId])).rows[0].result;
    assert.equal(effective.effective_status,'trusted');
    t.diagnostic('Preservation, RLS, RPC ACLs, triggers and isolated invoice release gate verified.');
  } finally{
    await db.exec('rollback').catch(()=>{});
    await db.exec('reset role').catch(()=>{});
    client.release();
    await pool.end();
  }
});

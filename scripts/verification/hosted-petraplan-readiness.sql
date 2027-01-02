-- Read-only catalogue check. No case rows, auth users or secrets queried.
-- Presence/ACL checks are prerequisites, NOT schema or E2E certification.
begin read only;
with expected(name) as (values
 ('bridge_actor_roles'), ('ingestion_logs'), ('records'), ('address_registry'),
 ('claims'), ('claim_evidence_links'), ('validation_results'), ('review_sessions'),
 ('release_certificates'), ('release_status_history'), ('bridge_invoice_evidence'),
 ('invoice_exception_requests'), ('invoice_exception_decisions'),
 ('trusted_evidence_sources'), ('source_verification_records'),
 ('semantic_evidence_assessments'), ('evidence_withdrawals'), ('invoice_duplicate_decisions')
)
select 'table' as kind,e.name,
 case when c.oid is null then 'MISSING' when not c.relrowsecurity then 'RLS_DISABLED'
 else 'PRESENT_RLS' end as status
from expected e left join pg_class c on c.relname=e.name and c.relkind in ('r','p')
 and c.relnamespace=(select oid from pg_namespace where nspname='public')
order by e.name;

with expected(name,service_expected) as (values
 ('bridge_capture_invoice_case',true), ('bridge_capture_hybrid_invoice_case',true), ('bridge_commit_review',true),
 ('bridge_release_case',true), ('bridge_revoke_case',true), ('bridge_current_release',true),
 ('bridge_claims_basis',true), ('bridge_claims_after_validation',true),
 ('bridge_check_invoice_exception',true), ('bridge_request_invoice_exception',true),
 ('bridge_decide_invoice_exception',true), ('bridge_invoice_duplicate_row',true),
 ('bridge_invoice_duplicate_candidates',true), ('bridge_invoice_duplicate_review_basis',true),
 ('bridge_decide_invoice_duplicates',true), ('bridge_check_invoice_duplicate_release',true),
 ('bridge_capture_invoice_case_without_duplicate_lock',false),
 ('bridge_release_case_without_duplicate_guard',false),
 ('bridge_record_source_verification',true), ('bridge_assess_verified_evidence',true),
 ('bridge_withdraw_evidence',true), ('bridge_check_verified_evidence',true)
)
select 'function' as kind,e.name,
 pg_get_function_identity_arguments(p.oid) as arguments,
 case when p.oid is null then 'MISSING'
 when has_function_privilege('anon',p.oid,'EXECUTE')
   or has_function_privilege('authenticated',p.oid,'EXECUTE') then 'BROWSER_EXECUTE'
 when has_function_privilege('service_role',p.oid,'EXECUTE') is distinct from e.service_expected
 then 'SERVICE_ACL_MISMATCH' else 'PRESENT_ACL' end as status,
 case when p.oid is not null then p.prosecdef end as security_definer,
 p.proconfig, md5(pg_get_functiondef(p.oid)) as definition_inventory_md5
from expected e left join pg_proc p on p.proname=e.name and p.prokind='f'
 and p.pronamespace=(select oid from pg_namespace where nspname='public')
order by e.name,arguments;

with expected(table_name,trigger_name) as (values
 ('release_status_history','release_status_history_append_only'),
 ('release_status_history','release_status_history_no_truncate'),
 ('release_status_history','release_status_history_guard'),
 ('release_status_history','release_status_history_audit'),
 ('bridge_invoice_evidence','invoice_evidence_append_only'),
 ('bridge_invoice_evidence','invoice_evidence_no_truncate'),
 ('invoice_exception_requests','exception_requests_immutable'),
 ('invoice_exception_decisions','exception_decisions_immutable'),
 ('invoice_duplicate_decisions','duplicate_decisions_immutable'),
 ('invoice_duplicate_decisions','duplicate_decisions_no_truncate'),
 ('release_certificates','zzzz_invoice_duplicate_certificate'),
 ('records','aaa_invoice_corpus_lock'),
 ('ingestion_logs','aaa_invoice_corpus_lock'),
 ('validation_results','aaa_invoice_corpus_lock'),
 ('bridge_invoice_evidence','aaa_invoice_corpus_lock')
)
select 'trigger' as kind,e.table_name,e.trigger_name,
 case when t.oid is null then 'MISSING'
 when t.tgenabled not in ('O','A') then 'DISABLED'
 else 'PRESENT_ENABLED' end as status,
 md5(pg_get_triggerdef(t.oid)) as definition_inventory_md5
from expected e left join pg_class c on c.relname=e.table_name
 and c.relnamespace=(select oid from pg_namespace where nspname='public')
 left join pg_trigger t on t.tgrelid=c.oid and t.tgname=e.trigger_name and not t.tgisinternal
order by e.table_name,e.trigger_name;

-- Strict PDF capture is locked until the additive proof column and its bound
-- are present. This only inspects the catalogue, never the invoice bytes.
select 'column' as kind,'bridge_invoice_evidence.pdfa_report' as name,
 case when exists(select 1 from information_schema.columns where table_schema='public'
  and table_name='bridge_invoice_evidence' and column_name='pdfa_report' and data_type='bytea')
  and exists(select 1 from pg_constraint where conrelid=to_regclass('public.bridge_invoice_evidence')
  and conname='invoice_pdfa_report_bounded' and convalidated) then 'PRESENT_BOUND' else 'MISSING_OR_UNVERIFIED' end as status;

select version,name from supabase_migrations.schema_migrations order by version;
rollback;

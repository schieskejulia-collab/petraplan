-- Reviewed candidate only. Extends the existing immutable invoice evidence.
-- Depends on 20261128051000_invoice_duplicate_release_guard.sql.
-- No data backfill, no new roles, no overwrite of historical evidence.
alter table public.bridge_invoice_evidence
 add column pdfa_report bytea
 constraint invoice_pdfa_report_bounded check (pdfa_report is null or
   (original_pdf is not null and octet_length(pdfa_report) between 1 and 4194304));

create or replace function public.bridge_capture_invoice_case_without_duplicate_lock(
  p_record_id uuid, p_expected_snapshot_id uuid, p_actor_id uuid,
  p_invoice bytea, p_report bytea, p_result jsonb, p_pdf bytea default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_source_hash text;
  v_report_hash text;
  v_basis_hash text;
  v_number text;
  v_seller text;
  v_case public.records%rowtype;
  v_previous public.bridge_invoice_evidence%rowtype;
  v_technical jsonb;
  v_release jsonb;
  v_revocation jsonb;
  v_snapshot uuid;
  v_conflict uuid;
  v_action uuid;
  v_resolution uuid;
  v_validation uuid;
  v_passed boolean;
  v_status text;
  v_reason text;
  v_now timestamptz;
  v_hybrid jsonb;
  v_visual jsonb;
  v_container jsonb;
  v_pdfa jsonb;
  v_pdfa_report bytea;
  v_basis_result jsonb;
  v_pdf_hash text;
  v_matched boolean;
begin
  perform 1 from public.bridge_actor_roles where user_id=p_actor_id and active and can_review for share;
  if not found then raise sqlstate 'PT403' using message='Invoice capture requires review permission'; end if;

  if p_record_id is null or p_invoice is null or p_report is null
    or octet_length(p_invoice) not between 1 and 8388608
    or octet_length(p_report) not between 1 and 33554432
    or p_result->>'contract' is distinct from 'en16931-invoice-v1'
    or coalesce(p_result->>'syntax','') not in ('UBL','CII')
    or jsonb_typeof(p_result->'fields') is distinct from 'object'
    or p_result#>'{decision,releaseAllowed}' is distinct from 'false'::jsonb
    or coalesce(p_result#>>'{decision,status}','') not in ('BLOCKED','READY_FOR_REVIEW') then
    raise sqlstate 'PT400' using message='Invoice inspection and KoSIT report are required';
  end if;

  v_source_hash := encode(sha256(p_invoice),'hex');
  v_report_hash := encode(sha256(p_report),'hex');
  v_technical := p_result->'technicalEvidence';
  if p_result->>'sourceSha256' is distinct from v_source_hash
    or v_technical->>'invoiceSha256' is distinct from v_source_hash
    or v_technical->>'reportSha256' is distinct from v_report_hash
    or jsonb_typeof(v_technical->'accepted') is distinct from 'boolean' then
    raise sqlstate 'PT409' using message='Invoice and KoSIT evidence do not match their byte hashes';
  end if;
  v_passed := p_result#>>'{decision,status}' = 'READY_FOR_REVIEW';
  if (p_pdf is null and p_result ? 'pdfComparison')
    or (p_pdf is not null and (octet_length(p_pdf) not between 1 and 8388608 or p_result->>'syntax' is distinct from 'CII'
      or (v_passed and p_result#>>'{pdfComparison,status}' is distinct from 'NEEDS_VISUAL_CONFIRMATION')
      or p_result#>>'{pdfComparison,pdfSha256}' is distinct from encode(sha256(p_pdf),'hex'))) then
    raise sqlstate 'PT409' using message='PDF evidence requires matching bytes and a pending visual review';
  end if;
  if v_passed and (v_technical->'accepted' is distinct from 'true'::jsonb
    or v_technical->>'validatorDecision' is distinct from 'accept'
    or p_result#>'{decision,blockers}' is distinct from '[]'::jsonb) then
    raise sqlstate 'PT409' using message='Invoice inspection lacks an accepted review basis';
  end if;

  -- Strict hybrid capture is additional evidence, not an alternative release
  -- contract. The original validator report is retained as binary evidence.
  if p_result ? 'strictHybrid' then
    v_hybrid := p_result->'strictHybrid';
    v_visual := p_result->'pdfComparison';
    v_container := v_hybrid->'hybridEvidence';
    v_pdfa := v_hybrid->'pdfaEvidence';
    v_pdf_hash := encode(sha256(p_pdf),'hex');
    if p_pdf is null or p_result->>'syntax' is distinct from 'CII'
      or v_hybrid->>'contract' is distinct from 'petraplan-hybrid-capture-v1'
      or v_hybrid->'manualVisualConfirmationRequired' is distinct from 'true'::jsonb
      or jsonb_typeof(v_hybrid->'reportBase64') is distinct from 'string'
      or length(v_hybrid->>'reportBase64') not between 4 and 5592408
      or v_visual->>'xmlSha256' is distinct from v_source_hash
      or coalesce(v_visual->>'status','') not in ('NEEDS_VISUAL_CONFIRMATION','DIFFERENT','NOT_COMPARABLE')
      or v_container->>'policy' is distinct from 'MILA-PP-HYBRID-PILOT-1'
      or v_container->>'pdfSha256' is distinct from v_pdf_hash
      or v_container->>'xmlSha256' is distinct from v_source_hash
      or v_container->>'attachmentName' is distinct from v_visual->>'attachmentName'
      or coalesce(v_container->>'status','') not in ('MATCHED','BLOCKED')
      or jsonb_typeof(v_container->'codes') is distinct from 'array'
      or v_pdfa->>'validator' is distinct from 'veraPDF'
      or v_pdfa->>'version' is distinct from '1.28.2'
      or v_pdfa->>'profile' is distinct from '3b'
      or v_pdfa->>'pdfSha256' is distinct from v_pdf_hash
      or v_pdfa->>'jarSha256' is distinct from '442bf0d7f53f9ce30caa7b4d350ca9b0d86084b8cafe60ed4e6d67778a597c22'
      or jsonb_typeof(v_pdfa->'accepted') is distinct from 'boolean'
      or jsonb_typeof(p_result#>'{decision,blockers}') is distinct from 'array'
      or p_result#>'{decision,blockers}' @> '["PDF_VISUAL_AMOUNT_CONFLICT"]'::jsonb then
      raise sqlstate 'PT409' using message='Strict hybrid evidence contract is incomplete or inconsistent';
    end if;
    begin
      v_pdfa_report := decode(v_hybrid->>'reportBase64','base64');
    exception when others then
      raise sqlstate 'PT409' using message='Malformed PDF/A proof encoding';
    end;
    if octet_length(v_pdfa_report) not between 1 and 4194304
      or replace(encode(v_pdfa_report,'base64'),E'\n','') is distinct from v_hybrid->>'reportBase64'
      or v_pdfa->>'reportSha256' is distinct from encode(sha256(v_pdfa_report),'hex')
      or (v_pdfa->'accepted' = 'true'::jsonb and v_pdfa->'code' is distinct from 'null'::jsonb)
      or (v_pdfa->'accepted' = 'false'::jsonb and v_pdfa->>'code' is distinct from 'PDFA_NOT_COMPLIANT')
      or (v_container->>'status' = 'MATCHED') is distinct from (jsonb_array_length(v_container->'codes')=0)
      or v_passed is distinct from (jsonb_array_length(p_result#>'{decision,blockers}')=0) then
      raise sqlstate 'PT409' using message='PDF/A report bytes or decision do not match';
    end if;
    v_matched := coalesce(v_container->>'status'='MATCHED'
      and v_visual->>'status'='NEEDS_VISUAL_CONFIRMATION'
      and ((v_container->>'profile'='XRECHNUNG' and v_visual->>'attachmentName'='xrechnung.xml')
        or (v_container->>'profile'='EN 16931' and v_visual->>'attachmentName'='factur-x.xml')),false);
    if (v_container->>'status'='MATCHED' and not v_matched)
      or (v_passed and (not v_matched or v_pdfa->'accepted' is distinct from 'true'::jsonb
          or v_technical#>>'{reportContract,status}' is distinct from 'MATCHED')) then
      raise sqlstate 'PT409' using message='Strict hybrid PDF/A or visual proof does not authorize review';
    end if;
    -- The report bytes live once, in bridge_invoice_evidence. Only metadata and
    -- their actual hash remain in the immutable ingestion snapshot.
    p_result := jsonb_set(p_result,'{strictHybrid}',v_hybrid - 'reportBase64');
  end if;

  v_number := case when p_result#>>'{fields,BT-1,status}' = 'observed'
    then nullif(btrim(p_result#>>'{fields,BT-1,values,0,original}'),'') end;
  v_seller := case when p_result#>>'{fields,BT-27,status}' = 'observed'
    then nullif(btrim(p_result#>>'{fields,BT-27,values,0,original}'),'') end;
  -- KoSIT report bytes contain a new timestamp on every run. Equivalent
  -- results retain the first report and never invalidate an existing review.
  v_basis_result := jsonb_set(p_result,'{technicalEvidence}',v_technical - 'reportSha256');
  -- veraPDF also emits volatile per-run report bytes (job path/timestamp).
  -- Keep the first exact report for equivalent content/rules/facts.
  if v_pdfa_report is not null then
    v_basis_result := v_basis_result #- '{strictHybrid,pdfaEvidence,reportSha256}';
  end if;
  v_basis_hash := encode(sha256(convert_to(v_basis_result::text,'UTF8')),'hex');

  if p_expected_snapshot_id is null then
    insert into public.records(id,source_system,source_reference,title,category,type,meaning,status,metadata)
      values(p_record_id,'petraplan-invoice',v_number,'Rechnung '||coalesce(v_number,p_record_id::text),
        'invoice','bridge_translation','EN 16931 Rechnung mit KoSIT-Prüfbeleg','warning',jsonb_build_object('invoice_seller',v_seller))
      on conflict (id) do nothing;
  end if;
  select * into v_case from public.records where id=p_record_id for update;
  if not found or v_case.source_system is distinct from 'petraplan-invoice'
    or v_case.category is distinct from 'invoice' then
    raise sqlstate 'PT409' using message='The specified case is not an invoice case';
  end if;
  if v_case.ingestion_log_id is not null then
    select * into v_previous from public.bridge_invoice_evidence
      where snapshot_id=v_case.ingestion_log_id and record_id=p_record_id;
    if not found then raise sqlstate 'PT409' using message='Current invoice evidence is unavailable'; end if;
    if v_previous.pdfa_report is not null and v_pdfa_report is null then
      raise sqlstate 'PT409' using message='Strict hybrid snapshot cannot be replaced without strict proof';
    end if;
    if v_previous.basis_hash = v_basis_hash
      and (p_expected_snapshot_id is not distinct from v_previous.snapshot_id
        or p_expected_snapshot_id is not distinct from v_previous.previous_snapshot_id) then
      return jsonb_build_object('record_id',p_record_id,'snapshot_id',v_previous.snapshot_id,
        'validation_id',v_previous.validation_id,'status',p_result#>>'{decision,status}','reused',true);
    end if;
  end if;
  if v_case.ingestion_log_id is distinct from p_expected_snapshot_id then
    raise sqlstate 'PT409' using message='Invoice snapshot changed; reload the case';
  end if;
  if v_case.ingestion_log_id is not null and (
    (v_case.source_reference is not null and v_number is distinct from v_case.source_reference)
    or (v_case.metadata->>'invoice_seller' is not null and v_seller is distinct from v_case.metadata->>'invoice_seller')
  ) then
    raise sqlstate 'PT409' using message='Invoice identity differs from the selected case';
  end if;
  -- Revisions are explicit. Invoice numbers are not used to find a case.
  v_release := public.bridge_current_release(p_record_id);
  if coalesce((v_release->>'ambiguous')::boolean,true) then
    raise sqlstate 'PT409' using message='Release authority is ambiguous';
  end if;
  v_now := clock_timestamp();
  if exists(select 1 from public.validation_results v join public.conflicts c on c.id=v.conflict_id
    where c.record_id=p_record_id and (v.created_at is null or v.created_at>=v_now))
    or coalesce((v_release->>'certified_at')::timestamptz>=v_now,false) then
    raise sqlstate 'PT409' using message='Invoice revision time is not newer than the existing decision basis';
  end if;
  v_status := case when v_passed then 'passed' else 'failed' end;
  v_reason := case when v_passed then 'KoSIT-Prüfung bestanden. Fachliche Prüfung erforderlich.'
    else 'Rechnungsvertrag oder KoSIT-Prüfung blockiert.' end;

  insert into public.ingestion_logs(source_system,source_reference,source_hash,raw_payload,extracted_schema,status,ingested_at)
    values('petraplan-invoice',v_number,v_source_hash,jsonb_build_object('xml_sha256',v_source_hash),
      p_result,'processed',v_now) returning id into v_snapshot;
  update public.records set ingestion_log_id=v_snapshot,status=case when v_passed then 'valid' else 'warning' end,
    source_reference=coalesce(source_reference,v_number),
    metadata=metadata || jsonb_build_object('invoice_seller',coalesce(metadata->>'invoice_seller',v_seller)) where id=p_record_id;

  insert into public.conflicts(record_id,conflict,conflict_type,reason,affected_fields)
    values(p_record_id,not v_passed,'invoice_validation',v_reason,array['INVOICE']) returning id into v_conflict;
  insert into public.resolution_actions(conflict_id,action_type,action_payload,actor_type,actor_id,reason)
    values(v_conflict,'suggest',jsonb_build_object('invoice_snapshot_id',v_snapshot),'system','petraplan-invoice',v_reason)
    returning id into v_action;
  insert into public.resolution_records(conflict_id,resolution_action_id,decision,resolution_reason,resolved_by_type,previous_status,new_status)
    values(v_conflict,v_action,'unresolved',v_reason,'system','warning','suggested') returning id into v_resolution;

  insert into public.validation_results(conflict_id,resolution_record_id,validation_type,status,reason,evidence,created_at)
    values(v_conflict,v_resolution,'business_rule',v_status,v_reason,
      jsonb_build_object('contract','en16931-invoice-v1','source_hash',v_source_hash,
        'source_snapshot_id',v_snapshot,'report_sha256',v_report_hash)
        || case when v_pdfa_report is null then '{}'::jsonb else jsonb_build_object(
            'pdf_sha256',v_pdf_hash,'pdfa_report_sha256',encode(sha256(v_pdfa_report),'hex')) end,v_now) returning id into v_validation;

  insert into public.bridge_invoice_evidence(snapshot_id,record_id,previous_snapshot_id,validation_id,
    actor_id,invoice_xml,original_pdf,kosit_report,pdfa_report,basis_hash,created_at)
    values(v_snapshot,p_record_id,p_expected_snapshot_id,v_validation,p_actor_id,p_invoice,p_pdf,p_report,v_pdfa_report,v_basis_hash,v_now);

  if v_release->>'effective_status' in ('trusted','exception') then
    v_revocation := public.bridge_revoke_case(p_record_id,(v_release->>'certificate_id')::uuid,p_actor_id,
      'Rechnungsgrundlage ersetzt durch Snapshot '||v_snapshot::text,
      case when v_passed then 'manual' else 'validation' end,
      case when v_passed then null else v_validation end);
    if v_revocation->>'effectiveStatus' is distinct from 'revoked' then
      raise sqlstate 'PT409' using message='The previous release could not be revoked';
    end if;
  end if;
  return jsonb_build_object('record_id',p_record_id,'snapshot_id',v_snapshot,'validation_id',v_validation,
    'status',p_result#>>'{decision,status}','revocation',v_revocation,'reused',false);
end;
$$;

-- The original duplicate-lock wrapper stays unchanged. Its renamed implementation
-- must remain owner-only, never callable by a client or service_role directly.
revoke all on function public.bridge_capture_invoice_case_without_duplicate_lock(uuid,uuid,uuid,bytea,bytea,jsonb,bytea)
 from public,anon,authenticated,service_role;

-- Separate entry-point is a schema-version gate, not a second capture engine.
-- An old schema cannot accept a new strict capture silently. The existing
-- SECURITY DEFINER wrapper still performs corpus locking and the role check.
create function public.bridge_capture_hybrid_invoice_case(
 p_record_id uuid,p_expected_snapshot_id uuid,p_actor_id uuid,
 p_invoice bytea,p_report bytea,p_result jsonb,p_pdf bytea
) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p_pdf is null or p_result#>>'{strictHybrid,contract}' is distinct from 'petraplan-hybrid-capture-v1' then
   raise sqlstate 'PT400' using message='Strict hybrid capture requires PDF/A proof';
 end if;
 return public.bridge_capture_invoice_case(p_record_id,p_expected_snapshot_id,p_actor_id,p_invoice,p_report,p_result,p_pdf);
end;
$$;
revoke all on function public.bridge_capture_hybrid_invoice_case(uuid,uuid,uuid,bytea,bytea,jsonb,bytea)
 from public,anon,authenticated;
grant execute on function public.bridge_capture_hybrid_invoice_case(uuid,uuid,uuid,bytea,bytea,jsonb,bytea)
 to service_role;

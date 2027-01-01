"""Prepare append-only SQL for the inspected PetraPlan core tables.

Revalidates the v2 export first. The SQL performs no DDL, role changes or release
writes. Execute only against the user-confirmed database after schema inspection.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.ingestion.tei import import_case
from backend.ingestion.tei_schema import PinnedTEISchemaValidator

SOURCE_SHA = '61dd5b372894e54c10f661740d0dd3fbfbfaeef4c99c55690eed4b4aae03f6d9'

SQL = '''DO $tei_import$
DECLARE
  v_input jsonb := __PAYLOAD__::jsonb;
  v_xml text;
  v_bytes bytea;
  v_doc xml;
  v_ingestion uuid;
  v_record uuid;
  v_count integer;
  v_anchor jsonb;
  v_summary jsonb;
BEGIN
  v_xml := v_input->>'original_xml';
  v_bytes := convert_to(v_xml, 'UTF8');
  IF octet_length(v_bytes) IS DISTINCT FROM 713504
     OR encode(sha256(v_bytes),'hex') IS DISTINCT FROM '__SOURCE_SHA__'
     OR v_input->>'source_sha256' IS DISTINCT FROM '__SOURCE_SHA__' THEN
    RAISE EXCEPTION 'TEI source bytes do not match the independently pinned original';
  END IF;
  IF v_input->>'case_contract' IS DISTINCT FROM 'henoch-tei-snapshot-v2'
     OR v_input#>>'{schema_evidence,status}' IS DISTINCT FROM 'PASS'
     OR v_input#>>'{schema_evidence,source_sha256}' IS DISTINCT FROM '__SOURCE_SHA__'
     OR v_input#>>'{schema_evidence,schema_sha256}' IS DISTINCT FROM '19d9bfd8c7b940c8466ebe8bfa07512f5b0f95f7e09b113d45d44c4bf95b3e3c'
     OR v_input->>'validation_allowed' IS DISTINCT FROM 'false'
     OR v_input->>'release_allowed' IS DISTINCT FROM 'false'
     OR v_input->>'translation_status' IS DISTINCT FROM 'UNPROVEN' THEN
    RAISE EXCEPTION 'TEI contract or local schema evidence mismatch';
  END IF;
  v_doc := xmlparse(document v_xml);
  IF cardinality(xpath('//t:div[@type="edition"]',v_doc,ARRAY[ARRAY['t','http://www.tei-c.org/ns/1.0']])) <> 2
     OR cardinality(xpath('//t:div[@subtype="chapter"]',v_doc,ARRAY[ARRAY['t','http://www.tei-c.org/ns/1.0']])) <> 216
     OR cardinality(xpath('//t:l',v_doc,ARRAY[ARRAY['t','http://www.tei-c.org/ns/1.0']])) <> 1058
     OR jsonb_array_length(v_input->'anchors') IS DISTINCT FROM 1274 THEN
    RAISE EXCEPTION 'TEI source or anchor coverage mismatch';
  END IF;
  SELECT count(DISTINCT value->>0) INTO v_count FROM jsonb_array_elements(v_input->'anchors');
  IF v_count <> 1274 THEN RAISE EXCEPTION 'Ambiguous TEI anchor keys'; END IF;
  FOR v_anchor IN SELECT value FROM jsonb_array_elements(v_input->'anchors') LOOP
    IF jsonb_array_length(v_anchor) <> 5
       OR (v_anchor->>2)::integer < 0 OR (v_anchor->>3)::integer <= (v_anchor->>2)::integer
       OR (v_anchor->>3)::integer > octet_length(v_bytes)
       OR encode(sha256(substring(v_bytes FROM (v_anchor->>2)::integer+1 FOR (v_anchor->>3)::integer-(v_anchor->>2)::integer)),'hex')
          IS DISTINCT FROM v_anchor->>4 THEN
      RAISE EXCEPTION 'TEI byte anchor verification failed';
    END IF;
  END LOOP;
  PERFORM pg_advisory_xact_lock(hashtextextended('henoch-tei:__SOURCE_SHA__',0));
  SELECT count(*), min(id::text)::uuid INTO v_count,v_ingestion
    FROM public.ingestion_logs WHERE source_system='betamasaheft_tei' AND source_hash='__SOURCE_SHA__';
  IF v_count > 1 THEN RAISE EXCEPTION 'Ambiguous existing TEI source'; END IF;
  v_summary := (v_input - 'original_xml' - 'anchors') || jsonb_build_object(
    'source_hash_basis','sha256:original_utf8_xml_bytes',
    'schema_evidence_origin','locally_recomputed_by_pinned_python_verifier; not executed by PostgreSQL',
    'persistence_scope','user_authorized_management_connection; no web UI intake assertion');
  IF v_count = 0 THEN
    INSERT INTO public.ingestion_logs(source_system,source_reference,source_hash,raw_payload,extracted_schema,status)
    VALUES('betamasaheft_tei','LIT1340EnochE@gitblob:319e0500df5c468c299a056ff5c3bec4f0bc58af','__SOURCE_SHA__',
      jsonb_build_object('original_xml',v_xml,'encoding','UTF-8','original_sha256','__SOURCE_SHA__',
        'source_url','https://github.com/BetaMasaheft/Works/blob/master/1001-2000/LIT1340EnochE.xml',
        'git_blob_sha1','319e0500df5c468c299a056ff5c3bec4f0bc58af'),v_summary,'processed') RETURNING id INTO v_ingestion;
    INSERT INTO public.records(ingestion_log_id,source_system,source_reference,title,description,category,type,metadata,meaning,status)
    VALUES(v_ingestion,'betamasaheft_tei','LIT1340EnochE',
      'Henoch – zwei Geʿez-Editionen, technischer TEI-Testfall',
      'Originalquelle und lokal geprüfte Schema-Belege. Speicherung über autorisierte Management-Verbindung; keine Web-Oberflächen-Abnahme.',
      'text_document','tei_case',v_summary || jsonb_build_object('case_id','HENOCH-TEI-001','review_required',true),
      'Technischer Quellbefund. Übersetzung und historische Bedeutung bleiben UNPROVEN.','warning') RETURNING id INTO v_record;
    INSERT INTO public.representation_evidence(
      ingestion_log_id,record_id,field_address,source_path,raw_representation,
      representation_format,fidelity_status,assessment_note,evidence_hash,observed_at)
    SELECT v_ingestion,v_record,'BM:LIT1340EnochE#'||(a.value->>0),a.value->>1,
      jsonb_build_object('source_sha256','__SOURCE_SHA__','key',a.value->>0,
        'byte_start',(a.value->>2)::integer,'byte_end',(a.value->>3)::integer,
        'xml_fragment_sha256',a.value->>4),
      'tei-byte-span','unknown',
      'Original byte interval and fragment SHA-256 verified by PostgreSQL. No rendered-text or translation assertion.',
      a.value->>4,transaction_timestamp()
    FROM jsonb_array_elements(v_input->'anchors') a(value);
  ELSE
    SELECT count(*),min(id::text)::uuid INTO v_count,v_record FROM public.records
      WHERE ingestion_log_id=v_ingestion AND type='tei_case' AND metadata->>'case_contract'='henoch-tei-snapshot-v2';
    IF v_count <> 1 THEN RAISE EXCEPTION 'Existing TEI source has an incomplete or ambiguous case'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.ingestion_logs WHERE id=v_ingestion AND status='processed' AND raw_payload->>'original_xml'=v_xml AND extracted_schema=v_summary)
       OR NOT EXISTS(SELECT 1 FROM public.records WHERE id=v_record AND status='warning' AND metadata=v_summary||jsonb_build_object('case_id','HENOCH-TEI-001','review_required',true)) THEN
      RAISE EXCEPTION 'Existing TEI case differs; no automatic overwrite';
    END IF;
  END IF;
  SELECT count(*) INTO v_count FROM public.representation_evidence
    WHERE record_id=v_record AND ingestion_log_id=v_ingestion AND representation_format='tei-byte-span';
  IF v_count <> 1274 THEN RAISE EXCEPTION 'Persisted TEI anchors incomplete'; END IF;
  IF EXISTS(SELECT 1 FROM public.representation_evidence e
    WHERE e.record_id=v_record AND e.ingestion_log_id=v_ingestion AND e.representation_format='tei-byte-span'
    AND (e.raw_representation->>'source_sha256' IS DISTINCT FROM '__SOURCE_SHA__'
      OR encode(sha256(substring(v_bytes FROM (e.raw_representation->>'byte_start')::integer+1
        FOR (e.raw_representation->>'byte_end')::integer-(e.raw_representation->>'byte_start')::integer)),'hex')
        IS DISTINCT FROM e.evidence_hash)) THEN
    RAISE EXCEPTION 'Persisted TEI anchor digest mismatch';
  END IF;
END
$tei_import$;
'''


def build_sql(original, case):
    if hashlib.sha256(original).hexdigest() != SOURCE_SHA:
        raise ValueError('This persistence profile is pinned to the Henoch source')
    projection = case['projection']
    rows = projection['chapters'] + projection['lines']
    anchors = [[r['key'],r['xpath'],r['byte_start'],r['byte_end'],r['xml_fragment_sha256']] for r in rows]
    for key, xpath, start, end, digest in anchors:
        if hashlib.sha256(original[start:end]).hexdigest() != digest:
            raise ValueError('Source anchor mismatch')
    manifest = {'case_contract':case['contract'],'source_sha256':SOURCE_SHA,'source_bytes':len(original),
                'schema_evidence':case['schemaEvidence'],'projection_gate':projection['gate'],
                'projection_warnings':projection['warnings'],'chapter_count':len(projection['chapters']),
                'line_count':len(projection['lines']),'anchor_count':len(anchors),
                'validation_allowed':False,'release_allowed':False,'translation_status':'UNPROVEN',
                'original_xml':original.decode('utf-8'),'anchors':anchors}
    payload = json.dumps(manifest,ensure_ascii=False,separators=(',',':'))
    delimiter = '$tei_payload_'+hashlib.sha256(payload.encode()).hexdigest()+'$'
    if delimiter in payload or '$tei_import$' in payload:
        raise ValueError('SQL delimiter collision')
    query = SQL.replace('__SOURCE_SHA__',SOURCE_SHA).replace('__PAYLOAD__',delimiter+payload+delimiter)
    if len(query.encode()) >= 2 * 1024 * 1024:
        raise ValueError('Import exceeds management query size bound')
    return query


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('export',type=Path)
    parser.add_argument('--schema',type=Path,required=True)
    parser.add_argument('--compiler-directory',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    args = parser.parse_args()
    validator = PinnedTEISchemaValidator(args.schema,args.compiler_directory)
    original,case = import_case(args.export.read_bytes(),SOURCE_SHA,validator)
    query = build_sql(original,case)
    with args.output.open('x',encoding='utf-8') as stream:
        stream.write(query)
    print(json.dumps({'query_bytes':len(query.encode()),'source_sha256':SOURCE_SHA,
                      'schema_status':case['schemaEvidence']['status'],
                      'anchors':len(case['projection']['chapters']) + len(case['projection']['lines']),
                      'output':str(args.output)}))


if __name__ == '__main__':
    main()

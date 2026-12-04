"""Local read-only TEI case pipeline. No database or release writes."""
import base64
import html
import json
from .tei_projection import inspect

CONTRACT = 'henoch-tei-snapshot-v2'
MAX_BYTES = 2 * 1024 * 1024


def project_tei(data, trusted_sha256, schema_validator=None):
    if not isinstance(data, bytes) or len(data) > MAX_BYTES:
        raise ValueError('TEI requires bytes, at most 2 MiB')
    # A single encoding policy prevents UTF-16 DTD/ENTITY scanner bypasses.
    data.decode('utf-8-sig', errors='strict')
    if not isinstance(trusted_sha256, str) or len(trusted_sha256) != 64 or any(c not in '0123456789abcdef' for c in trusted_sha256):
        raise ValueError('An independently pinned lowercase SHA-256 is required')
    projection = inspect(data, trusted_sha256)
    evidence = {'status': 'NOT_RUN', 'source_sha256': projection['source_sha256']}
    if schema_validator is not None and projection['gate'] != 'BLOCKED':
        evidence = schema_validator.assess(data)
        if evidence.get('source_sha256') != projection['source_sha256']:
            raise ValueError('Schema evidence does not match the source')
        projection['schema_validation'] = evidence['status']
        if evidence['status'] != 'PASS':
            projection['gate'] = 'BLOCKED'
    elif projection['gate'] == 'SNAPSHOT_VERIFIED':
        projection['gate'] = 'NEEDS_REVIEW'
    return {'contract': CONTRACT, 'projection': projection, 'schemaEvidence': evidence,
            'sourcePolicy': 'preserve', 'writePolicy': 'forbidden',
            'validation_allowed': False, 'release_allowed': False,
            'translation_status': 'UNPROVEN'}


def export_case(data, trusted_sha256, schema_validator=None):
    case = project_tei(data, trusted_sha256, schema_validator)
    if case['projection']['gate'] == 'BLOCKED':
        raise ValueError('Blocked source cannot become an exported case')
    return json.dumps({'case': case, 'original_base64': base64.b64encode(data).decode('ascii')},
                      ensure_ascii=False).encode('utf-8')


def import_case(exported, trusted_sha256, schema_validator=None):
    if not isinstance(exported, bytes) or len(exported) > 24 * MAX_BYTES:
        raise ValueError('Invalid or oversized case export')
    envelope = json.loads(exported)
    if not isinstance(envelope, dict) or set(envelope) != {'case', 'original_base64'}:
        raise ValueError('Invalid case envelope')
    encoded = envelope['original_base64']
    if not isinstance(encoded, str) or len(encoded) > 4 * ((MAX_BYTES + 2) // 3):
        raise ValueError('Invalid or oversized original bytes')
    original = base64.b64decode(encoded, validate=True)
    rebuilt = project_tei(original, trusted_sha256, schema_validator)
    if rebuilt['projection']['gate'] == 'BLOCKED' or envelope['case'] != rebuilt:
        raise ValueError('Source, projection or policy changed after export')
    return original, rebuilt


def render_case(case):
    p = case['projection']
    if p['gate'] == 'BLOCKED':
        raise ValueError('Blocked source has no readable case projection')
    esc = html.escape
    rows = ''.join(f'<section><h2>{esc(c["edition"])} / Kapitel {esc(c["chapter"])}</h2>'
                   f'<p lang="gez">{esc(c["text"])}</p><details><summary>Belegadresse</summary>'
                   f'<pre>{esc(c["xpath"])}\nBytes [{c["byte_start"]}, {c["byte_end"]})\n{c["xml_fragment_sha256"]}</pre></details></section>'
                   for c in p['chapters'])
    warnings = esc(json.dumps(p['warnings'], ensure_ascii=False))
    return ('<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<title>PetraPlan · TEI-Fallansicht</title><style>body{max-width:900px;margin:auto;padding:20px;font:18px/1.7 system-ui}'
            'pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}section{border-top:1px solid #ccc;padding:15px 0}</style>'
            '<h1>Henoch · lokale TEI-Fallansicht</h1><p>Übersetzung: ungeprüft. Validierung und Freigabe: gesperrt.</p>'
            f'<p>Status: {esc(p["gate"])}</p><p>SHA-256: <code>{esc(p["source_sha256"])}</code></p>'
            f'<p>Technische Schemaprüfung: {esc(case["schemaEvidence"]["status"])}</p>'
            f'<h2>Offene Quellbefunde</h2><pre>{warnings}</pre>{rows}</html>')

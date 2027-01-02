"""Existing local file entry, repaired as a strictly observation-only CLI.

No API, cloud upload, AI, database, candidate confirmation or write to originals.
Industry is user-selected context from the existing catalogue, not field meaning.
"""
import argparse
import hashlib
import json
from pathlib import Path

from .ingestion.load_csv import load_csv
from .ingestion.load_excel import load_excel
from .ingestion.load_text import load_text
from .ingestion.tabular_contract import MAX_BYTES, PREVIEW_ROWS

CATALOG = Path(__file__).resolve().parents[1] / 'frontend/mobile-app/src/lib/industry-catalog.generated.json'
GATE = {
    'sourceIdentityVerified': False, 'caseCreationAllowed': False,
    'canonicalRecord': None, 'candidateConfirmation': 'not_confirmed',
    'claimDraft': 'not_created', 'decisionSnapshot': 'not_created',
    'releaseAllowed': False, 'persisted': False, 'writePolicy': 'forbidden',
}

def industry_context(industry):
    if industry is None:
        return None
    rows = json.loads(CATALOG.read_text(encoding='utf-8'))['industries']
    for row in rows:
        if row['id'] == industry:
            return {'id': industry, 'label': row['label'], 'mode': 'user_selected_context_only'}
    raise ValueError('Unknown industry profile')

def ingest_file(file_path, premium=False, *, industry=None, delimiter=None):
    if premium:
        # Legacy premium/approval modules are incomplete placeholders. Never
        # bypass them into execution: retain the requirement, deny execution.
        return {'premium_requested': True, 'approval_required': True, 'status': 'BLOCKED',
                'gate': dict(GATE)}
    context = industry_context(industry)
    path = Path(file_path)
    suffix = path.suffix.lower()
    if suffix not in ('.csv', '.txt', '.xlsx'):
        raise ValueError('Only explicit .csv, tabular .txt and .xlsx are supported')
    with path.open('rb') as source:
        data = source.read(MAX_BYTES + 1)
    if not 1 <= len(data) <= MAX_BYTES:
        raise ValueError('File requires 1 byte to 1 MiB')
    if suffix == '.xlsx':
        if delimiter is not None:
            raise ValueError('Delimiter applies only to delimited text')
        sheets, used, representation = load_excel(data), None, 'workbook_parser_observations'
    else:
        used = delimiter if delimiter is not None else (',' if suffix == '.csv' else '\t')
        sheets = (load_csv if suffix == '.csv' else load_text)(data, used)
        representation = 'parsed_text_cells_no_type_inference'
    return {
        'contract': 'local-tabular-observation-v1', 'mode': 'free', 'status': 'OBSERVATIONS_ONLY',
        'industry': context, 'format': suffix[1:], 'delimiter': used,
        'receipt': {'sha256': hashlib.sha256(data).hexdigest(), 'bytes': len(data)},
        'representation': representation, 'previewRowsPerSheet': PREVIEW_ROWS,
        'sheets': sheets, 'sourcePolicy': 'preserve', 'semanticPolicy': 'do_not_infer',
        'gate': dict(GATE),
    }

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file', type=Path)
    parser.add_argument('--industry', help='Existing industry key; context only')
    parser.add_argument('--delimiter', choices=('comma', 'semicolon', 'tab'))
    args = parser.parse_args()
    delimiter = {'comma': ',', 'semicolon': ';', 'tab': '\t', None: None}[args.delimiter]
    try:
        report = ingest_file(args.file, industry=args.industry, delimiter=delimiter)
    except (OSError, ValueError):
        # Do not print potentially private source contents, parser traces or paths.
        parser.exit(2, 'Local file not accepted under the observation contract.\n')
    print(json.dumps(report, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()

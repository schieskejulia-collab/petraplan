"""Run from the repository root; creates only new local output files."""
import argparse
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.ingestion.tei import MAX_BYTES, export_case, import_case, render_case
from backend.ingestion.tei_schema import PinnedTEISchemaValidator

parser = argparse.ArgumentParser()
parser.add_argument('source', type=Path)
parser.add_argument('--sha256', required=True)
parser.add_argument('--output', type=Path, required=True)
parser.add_argument('--schema', type=Path, required=True)
parser.add_argument('--compiler-directory', type=Path, required=True)
args = parser.parse_args()
with args.source.open('rb') as stream:
    original = stream.read(MAX_BYTES + 1)
validator = PinnedTEISchemaValidator(args.schema, args.compiler_directory)
exported = export_case(original, args.sha256, validator)
restored, case = import_case(exported, args.sha256, validator)
if restored != original:
    raise SystemExit('Original bytes were not restored')
# Refuse existing directories, source overwrites and partial overwrites.
args.output.mkdir(parents=True, exist_ok=False)
(args.output / 'case.json').write_bytes(exported)
(args.output / 'case.html').write_text(render_case(case), encoding='utf-8')
print(f"{case['projection']['gate']}: {len(case['projection']['chapters'])} chapters, {len(case['projection']['lines'])} lines; schema={case['schemaEvidence']['status']}; original bytes restored")

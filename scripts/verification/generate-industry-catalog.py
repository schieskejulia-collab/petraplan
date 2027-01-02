"""Generate a read-only UI/CLI catalogue from the existing Mila industry definitions."""
import argparse
import json
from pathlib import Path
import runpy

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'python-backend/app/industry.py'
TARGET = ROOT / 'frontend/mobile-app/src/lib/industry-catalog.generated.json'

def render():
    definitions = runpy.run_path(str(SOURCE))
    labels, integrations = definitions['INDUSTRY_LABELS'], definitions['INDUSTRY_INTEGRATIONS']
    if set(labels) != set(integrations):
        raise ValueError('Industry definitions are out of sync')
    return json.dumps({
        'source': 'python-backend/app/industry.py',
        'industries': [{'id': key, 'label': label, 'typicalIntegrations': integrations[key]}
                       for key, label in labels.items()],
    }, ensure_ascii=False, indent=2) + '\n'

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    expected = render()
    if args.check:
        if TARGET.read_text(encoding='utf-8') != expected:
            raise SystemExit('Industry catalogue is stale; regenerate from the original profile module.')
        print('Industry catalogue matches original definitions.')
    else:
        TARGET.parent.mkdir(parents=True, exist_ok=True)
        TARGET.write_text(expected, encoding='utf-8')

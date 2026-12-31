"""Explicitly download the three immutable public schema/compiler blobs for CI."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import sys
import urllib.request
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.ingestion.tei_schema import SCHEMA_SHA, COMPILER

RESOURCES = {
    'tei-betamesaheft.rng': ('BetaMasaheft/Schema', '87c108d598b67eaa747162e2db3ae436b9d9e709', SCHEMA_SHA),
    'iso_svrl_for_xslt2.xsl': ('Schematron/schematron', '373270d0055b99d21731224b872c46818f209b8e', COMPILER['iso_svrl_for_xslt2.xsl']),
    'iso_schematron_skeleton_for_saxon.xsl': ('Schematron/schematron', 'd18f21626a972d8cde5e010bd92b8b7b9bbd1b14', COMPILER['iso_schematron_skeleton_for_saxon.xsl']),
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    for name, (repo, blob, digest) in RESOURCES.items():
        request = urllib.request.Request(f'https://api.github.com/repos/{repo}/git/blobs/{blob}',
                                         headers={'User-Agent': 'PetraPlan-TEI-verification'})
        with urllib.request.urlopen(request, timeout=30) as response:
            payload = response.read(4 * 1024 * 1024 + 1)
        if len(payload) > 4 * 1024 * 1024:
            raise ValueError('Oversized schema download')
        value = json.loads(payload)
        if value.get('sha') != blob or value.get('encoding') != 'base64':
            raise ValueError('Unexpected public blob response')
        data = base64.b64decode(''.join(value['content'].split()), validate=True)
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('Downloaded resource digest mismatch')
        (args.output / name).write_bytes(data)
        print(f'{name}: pinned SHA-256 verified')


if __name__ == '__main__':
    main()

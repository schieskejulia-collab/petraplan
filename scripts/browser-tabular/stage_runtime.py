"""Build-only self-hosted runtime: exact existing Python adapter and pinned wheels.

No source/user files, secrets, database or API. Browser downloads only these assets.
"""
import hashlib
import json
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
VERSION = '314.0.8'
TARGET = ROOT / 'frontend/mobile-app/public/tabular-runtime' / VERSION
SOURCES = (
    'backend/ingestion_main.py',
    'backend/ingestion/load_csv.py',
    'backend/ingestion/load_excel.py',
    'backend/ingestion/load_text.py',
    'backend/ingestion/tabular_contract.py',
    'frontend/mobile-app/src/lib/industry-catalog.generated.json',
)
ASSETS = ('pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm',
          'python_stdlib.zip', 'pyodide-lock.json')
WHEELS = ('openpyxl-3.1.5-py2.py3-none-any.whl', 'et_xmlfile-2.0.0-py3-none-any.whl')

def sha(data):
    return hashlib.sha256(data).hexdigest()

def write_member(archive, name, data):
    entry = ZipInfo(name, date_time=(2027, 1, 1, 0, 0, 0))
    entry.compress_type = ZIP_DEFLATED
    entry.external_attr = 0o644 << 16
    archive.writestr(entry, data)

def main():
    core = HERE / 'node_modules/pyodide'
    if json.loads((core / 'package.json').read_text())['version'] != VERSION:
        raise SystemExit('Unexpected browser Python runtime version')
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='petraplan-tabular-build-') as tmp:
        temp = Path(tmp)
        stage = temp / 'assets'
        stage.mkdir()
        wheels = temp / 'wheels'
        wheels.mkdir()
        subprocess.run([sys.executable, '-m', 'pip', 'download', '--only-binary=:all:',
                        '--require-hashes', '--no-deps', '--dest', str(wheels),
                        '-r', str(ROOT/'backend/ingestion/requirements-tabular.txt')], check=True)
        if {p.name for p in wheels.iterdir()} != set(WHEELS):
            raise SystemExit('Unexpected wheel set')
        source_hashes, wheel_hashes, names = {}, {}, set()
        with ZipFile(stage/'python-engine.zip', 'w') as bundle:
            for path in SOURCES:
                data = (ROOT / path).read_bytes()
                write_member(bundle, path, data)
                source_hashes[path] = sha(data)
                names.add(path)
            for filename in WHEELS:
                wheel = wheels / filename
                wheel_hashes[filename] = sha(wheel.read_bytes())
                with ZipFile(wheel) as package:
                    for part in sorted(package.infolist(), key=lambda p:p.filename):
                        if part.is_dir():
                            continue
                        name = part.filename
                        p = PurePosixPath(name)
                        if p.is_absolute() or '..' in p.parts or '\\' in name or name in names:
                            raise SystemExit('Unsafe or duplicate wheel path')
                        write_member(bundle, name, package.read(part))
                        names.add(name)
        for name in ASSETS:
            shutil.copyfile(core/name, stage/name)
        shutil.copyfile(HERE/'tabular-worker.mjs',stage/'worker.mjs')
        (stage/'NOTICE.txt').write_text(
            'Pyodide 314.0.8 (MPL-2.0), upstream source and releases: https://github.com/pyodide/pyodide/releases\n'
            'Python packages openpyxl 3.1.5 and et-xmlfile 2.0.0: wheel metadata and licenses included in python-engine.zip.\n',
            encoding='utf-8')
        manifest = {
            'runtime': VERSION, 'sources': source_hashes, 'wheels': wheel_hashes,
            'assets': {p.name: sha(p.read_bytes()) for p in sorted(stage.iterdir())},
        }
        (stage/'manifest.json').write_text(json.dumps(manifest, indent=2, sort_keys=True)+'\n')
        if TARGET.exists():
            shutil.rmtree(TARGET)
        shutil.copytree(stage,TARGET)
        print(f'Staged self-hosted browser Python {VERSION}: '
              f'{sum(p.stat().st_size for p in TARGET.iterdir())} bytes; '
              f'{len(source_hashes)} exact project files, {len(wheel_hashes)} pinned wheels')

if __name__ == '__main__':
    main()

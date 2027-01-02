// A fresh worker for exactly one local file. No network destination accepts file data.
import { loadPyodide } from './pyodide.mjs';

const base = new URL('./', import.meta.url);
let used = false;
self.onmessage = async ({ data }) => {
  if (used) return;
  used = true;
  try {
    if (data?.type !== 'inspect' || !['csv','txt','xlsx'].includes(data.format)
      || !(data.bytes instanceof ArrayBuffer) || data.bytes.byteLength < 1
      || data.bytes.byteLength > 1024 * 1024
      || typeof data.industry !== 'string' || !['',',',';','\t'].includes(data.delimiter)
      || (data.format === 'xlsx' && data.delimiter !== '')) {
      throw new Error('Invalid local request');
    }
    const [python, response] = await Promise.all([
      loadPyodide({indexURL: base.href, stdout: () => {}, stderr: () => {}}),
      fetch(new URL('python-engine.zip', base), {credentials:'omit',redirect:'error',cache:'no-cache'}),
    ]);
    if (!response.ok || response.redirected || new URL(response.url).origin !== base.origin) {
      throw new Error('Runtime bundle unavailable');
    }
    if (python.version !== '314.0.8') throw new Error('Unexpected runtime version');
    const bundle = await response.arrayBuffer();
    python.unpackArchive(new Uint8Array(bundle), 'zip', {extractDir:'/petraplan'});
    // All Python modules are packaged from the existing repository. The fixed
    // path is not a user filename. Only inert arguments cross the JS/Python boundary.
    const path = '/petraplan-input.' + data.format;
    python.FS.writeFile(path, new Uint8Array(data.bytes));
    python.globals.set('_tabular_path', path);
    python.globals.set('_tabular_industry', data.industry);
    python.globals.set('_tabular_delimiter', data.delimiter);
    self.postMessage({type:'processing'});
    const json = python.runPython(`
import sys, json
sys.path.insert(0, '/petraplan')
from backend.ingestion_main import ingest_file
json.dumps(ingest_file(_tabular_path, industry=_tabular_industry or None,
                      delimiter=_tabular_delimiter or None),
           ensure_ascii=True, separators=(',', ':'), allow_nan=False)
`);
    python.FS.unlink(path);
    if (typeof json !== 'string' || json.length > 2 * 1024 * 1024) throw new Error('Observation report too large');
    self.postMessage({type:'result',report:JSON.parse(json)});
  } catch {
    // No original values, filenames, tracebacks, or runtime errors in logs.
    self.postMessage({type:'error'});
  } finally {
    self.close();
  }
};

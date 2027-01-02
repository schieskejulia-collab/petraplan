"""Run the real staged WebAssembly worker against native importer reports.
Only synthetic data and a loopback HTTP server. No database or external host.
"""
import argparse
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
import os
from pathlib import Path
import tempfile
from threading import Thread
from zipfile import ZipFile

from openpyxl import Workbook
from playwright.sync_api import sync_playwright
from backend.ingestion_main import ingest_file

ROOT = Path(__file__).resolve().parents[2]
RUNTIME = 'tabular-runtime/314.0.8'

def workbook():
    wb=Workbook()
    ws=wb.active
    ws.title='Auftrag'
    ws.append(['ID','ID','Betrag','Formel'])
    ws.append(['001024',1024,12.5,'=1+2'])
    ws['B2'].number_format='000000'
    second=wb.create_sheet('Stunden')
    second.append(['id','text'])
    second.append(['02','  Original  '])
    output=BytesIO()
    wb.save(output)
    wb.close()
    return output.getvalue()

def worker_result(page, data, kind, delimiter, industry='handwerk'):
    return page.evaluate("""({data,kind,delimiter,industry,runtime})=>new Promise((resolve,reject)=>{
      const w=new Worker('/'+runtime+'/worker.mjs',{type:'module'});
      const timer=setTimeout(()=>{w.terminate();reject(Error('worker timeout'));},60000);
      w.onmessage=e=>{if(e.data.type==='processing')return;clearTimeout(timer);w.terminate();resolve(e.data);};
      w.onerror=e=>{clearTimeout(timer);w.terminate();reject(Error(e.message));};
      const bytes=Uint8Array.from(data).buffer;
      w.postMessage({type:'inspect',format:kind,industry,delimiter,bytes},[bytes]);
    })""",{'data':list(data),'kind':kind,'delimiter':delimiter,'industry':industry,'runtime':RUNTIME})

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--assets-dir',type=Path,default=ROOT/'frontend/mobile-app/dist')
    args=parser.parse_args()
    assets=args.assets_dir.resolve()
    folder=assets/RUNTIME
    manifest=json.loads((folder/'manifest.json').read_text())
    assert manifest['runtime']=='314.0.8'
    with ZipFile(folder/'python-engine.zip') as archive:
        for path,digest in manifest['sources'].items():
            data=(ROOT/path).read_bytes()
            assert sha256(data).hexdigest()==digest
            assert archive.read(path)==data
    for name,digest in manifest['assets'].items():
        assert sha256((folder/name).read_bytes()).hexdigest()==digest
    print('PASS exact staged Python source bytes and asset checksums')
    seen=[]
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_GET(self):
            seen.append(('GET',self.path))
            return super().do_GET()
        def do_POST(self):
            seen.append(('POST',self.path))
            self.send_error(405)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(assets)))
    Thread(target=server.serve_forever,daemon=True).start()
    origin=f'http://127.0.0.1:{server.server_port}'
    try:
        with sync_playwright() as pw,tempfile.TemporaryDirectory() as tmp:
            browser=pw.chromium.launch(executable_path=os.environ.get('PETRAPLAN_CHROMIUM_PATH'))
            context=browser.new_context()
            unexpected=[]
            def route(request_route):
                req=request_route.request
                if req.method=='GET' and req.url.startswith(origin+'/'+RUNTIME+'/'):
                    return request_route.continue_()
                unexpected.append((req.method,req.url))
                return request_route.abort()
            context.route('**/*',route)
            page=context.new_page()
            page.goto(origin+'/'+RUNTIME+'/NOTICE.txt')
            storage=page.evaluate('JSON.stringify(localStorage)')
            tests=[
                ('csv',b'ID;ID;Amount\r\n001024;NA;"1.250,50"\r\n',';','handwerk'),
                ('txt',b'ID\tText\n001\tfirst\n002\n','\t','cleaning'),
                ('xlsx',workbook(),'','retail'),
            ]
            for fmt,data,delimiter,industry in tests:
                path=Path(tmp)/('synthetic.'+fmt)
                path.write_bytes(data)
                expected=ingest_file(path,industry=industry,delimiter=delimiter or None)
                received=worker_result(page,data,fmt,delimiter,industry)
                assert received['type']=='result', (fmt,received)
                assert received['report']==expected, fmt
                assert path.read_bytes()==data
                print('PASS exact native/WASM report parity',fmt,expected['receipt']['sha256'])
            assert worker_result(page,b'not a workbook','xlsx','')['type']=='error'
            assert worker_result(page,b'ID\n1','csv',',','not-an-industry')['type']=='error'
            assert worker_result(page,b'ID\n1','xls','')['type']=='error'
            assert page.evaluate('JSON.stringify(localStorage)')==storage
            assert not unexpected,unexpected
            assert all(method=='GET' and path.startswith('/'+RUNTIME+'/') for method,path in seen),seen
            print('PASS malformed inputs blocked; runtime GET only; no source upload or storage')
            context.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()

if __name__=='__main__':
    main()

// Fixed local synthetic test harness. No source connections, API, credentials,
// database, additional parser or production bundle. Node 24 strips TS types;
// the normal application TypeScript build remains a separate gate.
import { stripTypeScriptTypes } from 'node:module';
import { readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync } from 'node:fs';
import { resolve,dirname,basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const lib='frontend/mobile-app/src/lib/';
const dest=resolve(root,'frontend/mobile-app/.bridge-test-build');
mkdirSync(dest,{recursive:true});
for(const p of [
  ...['bridge-sap-catalogue-v1','bridge-sap-coverage-proof','bridge-sap-snapshot-adapter','bridge-sap-position-check','bridge-adapter-contract','bridge-source-observation','bridge-local-source-intake','bridge-source-admission'].map(x=>lib+x+'.ts'),
  'api-server/src/services/claimFromCandidate.ts','api-server/src/services/stinodinoClaimBoundary.test.ts',
]){
  const source=readFileSync(resolve(root,p),'utf8');
  // Existing tests import .js outputs. Generate only these fixed paths.
  writeFileSync(resolve(dest,basename(p,'.ts')+'.js'),stripTypeScriptTypes(source,{mode:'transform'}));
}
// Generated test copy only: the canonical browser-compatible .mjs sources remain
// in src/lib/bridge-edifact and the historical test paths re-export them.
const ediDest=resolve(dest,'bridge-edifact');
mkdirSync(ediDest,{recursive:true});
for (const name of ['stinodino-entry.mjs','stinodino-bridge-handoff.mjs']) {
  copyFileSync(resolve(root,lib,'bridge-edifact',name),resolve(ediDest,name));
}
const files=[
  ...['bridge-sap-snapshot-adapter','bridge-sap-coverage-proof','bridge-sap-position-check','bridge-industry-fixture-boundary','bridge-local-source-intake','bridge-sap-one-order','bridge-sap-sandbox-transport','bridge-source-admission'].map(x=>'frontend/mobile-app/tests/'+x+'.test.mjs'),
  ...readdirSync(resolve(root,'tests/edifact')).filter(x=>x.endsWith('.test.mjs')).sort().map(x=>'tests/edifact/'+x),
  ...readdirSync(resolve(root,'scripts/tests')).filter(x=>/^sap-.*\.test\.mjs$/.test(x)).sort().map(x=>'scripts/tests/'+x),
  'frontend/mobile-app/.bridge-test-build/stinodinoClaimBoundary.test.js'
];
const r=spawnSync(process.execPath,['--test',...files],{cwd:root,stdio:'inherit'});
process.exitCode=r.status??1;

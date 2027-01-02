import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { assessUnverifiedSourceAdmission } from '../../frontend/mobile-app/.bridge-test-build/bridge-source-admission.js';

test('all sector contexts use the shared fail-closed observation boundary', () => {
  const parent = mkdtempSync(join(tmpdir(), 'industry-tabular-proof-'));
  try {
    const source = Buffer.from('OrderID;Amount\r\n001024;1.250,50\r\n', 'utf8');
    const file = join(parent, 'synthetic.csv');
    const hash = createHash('sha256').update(source).digest('hex');
    writeFileSync(file, source);
    const catalogue = JSON.parse(readFileSync(new URL('../../frontend/mobile-app/src/lib/industry-catalog.generated.json', import.meta.url)));
    const sap = assessUnverifiedSourceAdmission({kind:'sap',origin:'local_export', adapterVersion:'fixture', evidenceReferences:['sha256:'+hash]});
    const edi = assessUnverifiedSourceAdmission({kind:'edifact',origin:'local_export', adapterVersion:'fixture', evidenceReferences:['sha256:'+hash]});
    assert.deepEqual(sap.gate, edi.gate);
    for (const profile of catalogue.industries) {
      const out = JSON.parse(execFileSync('python3', ['-m','backend.ingestion_main',file,'--industry',profile.id,'--delimiter','semicolon'], {encoding:'utf8'}));
      assert.equal(out.industry.id, profile.id);
      assert.equal(out.receipt.sha256, hash);
      assert.deepEqual(out.gate, sap.gate);
      assert.equal(out.sheets[0].preview[1].cells[0].observedValue, '001024');
      assert.equal(out.status, 'OBSERVATIONS_ONLY');
    }
    assert.deepEqual(readFileSync(file), source);
  } finally {
    rmSync(parent, { recursive:true, force:true });
  }
});

// Consume the generated TEI case using the existing bridge structure observer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { observeSourceStructure } from '../frontend/mobile-app/src/lib/bridge-source-observation.ts';
const envelope = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
assert.equal(envelope.case.contract, 'henoch-tei-snapshot-v1');
assert.equal(envelope.case.release_allowed, false);
assert.equal(envelope.case.validation_allowed, false);
const source = envelope.case.projection;
const before = JSON.stringify(source);
const observed = observeSourceStructure(source);
assert.equal(observed.fields.find(f => f.path === 'chapters').arrayItemCount, 216);
assert.equal(observed.fields.find(f => f.path === 'lines').arrayItemCount, 1058);
assert.equal(observed.policy, 'observe_only');
assert.equal(observed.semanticPolicy, 'do_not_infer');
assert.equal(JSON.stringify(source), before);
console.log('Existing bridge observer: 216 chapters, 1058 lines; source preserved; no inferred meaning.');

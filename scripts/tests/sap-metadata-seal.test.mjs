import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { sealMetadata, openMetadata, sealOrderCapture, openOrderCapture } from '../sap-metadata-seal.mjs';

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' });
const privateKey = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
const body = '\ufeff<metadata>constructed-private-marker ä</metadata>';
const observation = { body, bodySha256: createHash('sha256').update(body).digest('hex'), status: 200 };

test('encrypted metadata receipt recovers exact body and digest for its recipient', () => {
  const envelope = sealMetadata(observation, publicKey);
  assert.equal(JSON.stringify(envelope).includes('constructed-private-marker'), false);
  assert.deepEqual(openMetadata(envelope, privateKey), observation);
  assert.notDeepEqual(envelope, sealMetadata(observation, publicKey));
});

test('ciphertext, authentication tag, wrapped key and envelope identity tampering are rejected', () => {
  const sealed = sealMetadata(observation, publicKey);
  for (const field of ['ciphertext', 'tag', 'wrappedKey', 'iv', 'recipientSha256', 'kind', 'cipher', 'keyWrap']) {
    const changed = structuredClone(sealed);
    changed[field] = (changed[field][0] === 'A' ? 'B' : 'A') + changed[field].slice(1);
    assert.throws(() => openMetadata(changed, privateKey), /METADATA_SEAL_INVALID/, field);
  }
});

test('a different recipient and a wrong body digest cannot be accepted', () => {
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sealed = sealMetadata(observation, publicKey);
  assert.throws(() => openMetadata(sealed, other.privateKey.export({ type: 'pkcs8', format: 'pem' })), /METADATA_SEAL_INVALID/);
  assert.throws(() => openMetadata(sealMetadata({ ...observation, bodySha256: '0'.repeat(64) }, publicKey), privateKey), /METADATA_SEAL_INVALID/);
});

test('order and metadata receipt purposes cannot be interchanged', () => {
  const order = sealOrderCapture(observation, publicKey);
  assert.deepEqual(openOrderCapture(order, privateKey), observation);
  assert.throws(() => openMetadata(order, privateKey), /METADATA_SEAL_INVALID/);
  assert.throws(() => openOrderCapture(sealMetadata(observation, publicKey), privateKey), /METADATA_SEAL_INVALID/);
});

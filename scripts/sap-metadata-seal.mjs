import { createCipheriv, createDecipheriv, createHash, createPublicKey, randomBytes, publicEncrypt, privateDecrypt, constants } from 'node:crypto';

const fingerprint = key => createHash('sha256').update(createPublicKey(key).export({ type: 'spki', format: 'der' })).digest('hex');
const fail = () => { throw new Error('METADATA_SEAL_INVALID'); };

/** Recipient public key only; private key is never provisioned to the runner. */
function seal(observation, publicKeyPem, kind) {
  const recipient = createPublicKey(publicKeyPem);
  if (recipient.asymmetricKeyType !== 'rsa' || recipient.asymmetricKeyDetails.modulusLength < 2048) fail();
  const key = randomBytes(32), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(kind));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(observation), 'utf8'), cipher.final()]);
  return {
    kind, cipher: 'AES-256-GCM', keyWrap: 'RSA-OAEP-SHA256',
    recipientSha256: createHash('sha256').update(recipient.export({ type: 'spki', format: 'der' })).digest('hex'),
    wrappedKey: publicEncrypt({ key: recipient, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, key).toString('base64'),
    iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64'),
  };
}

/** Local recovery only. No private-key path or credential is built into this module. */
function open(envelope, privateKeyPem, kind) {
  try {
    if (envelope.kind !== kind || envelope.cipher !== 'AES-256-GCM' || envelope.keyWrap !== 'RSA-OAEP-SHA256' || fingerprint(privateKeyPem) !== envelope.recipientSha256) fail();
    const decode = (v, max) => {
      if (typeof v !== 'string' || v.length > max || !/^[A-Za-z0-9+/]*={0,2}$/.test(v) || v.length % 4) fail();
      return Buffer.from(v, 'base64');
    };
    const iv = decode(envelope.iv, 16), tag = decode(envelope.tag, 24);
    if (iv.length !== 12 || tag.length !== 16) fail();
    const key = privateDecrypt({ key: privateKeyPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, decode(envelope.wrappedKey, 2048));
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(kind)); decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(decode(envelope.ciphertext, 20_000_000)), decipher.final()]);
    const observation = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext));
    if (typeof observation.body !== 'string' || createHash('sha256').update(observation.body).digest('hex') !== observation.bodySha256) fail();
    return observation;
  } catch { fail(); }
}

export const sealMetadata = (observation, key) => seal(observation, key, 'private_sap_metadata_capture_v1');
export const openMetadata = (envelope, key) => open(envelope, key, 'private_sap_metadata_capture_v1');
export const sealOrderCapture = (observation, key) => seal(observation, key, 'private_sap_order_capture_v1');
export const openOrderCapture = (envelope, key) => open(envelope, key, 'private_sap_order_capture_v1');

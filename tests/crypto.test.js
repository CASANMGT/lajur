import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cryptoAvailable, createLockConfig, decryptJson, encryptJson, isEncryptedEnvelope, unlockStorageKey,
} from '../src/data/crypto.js';

test('AES-GCM local encryption round-trips and rejects wrong passphrase or tampering', async () => {
  assert.equal(cryptoAvailable(), true);
  const { config, key } = await createLockConfig('rahasia-lokal-123');
  assert.equal(config.enabled, true);
  assert.equal(config.alg, 'A256GCM');
  assert.equal(config.iterations, 150_000);

  const sample = { customers: [{ id: 'CUS-1', name: 'Budi Rahasia' }], notes: ['PII'] };
  const envelope = await encryptJson(sample, key);
  assert.equal(isEncryptedEnvelope(envelope), true);
  assert.equal(JSON.stringify(envelope).includes('Budi'), false);
  assert.equal(JSON.stringify(envelope).includes('customers'), false);
  assert.deepEqual(await decryptJson(envelope, key), sample);

  const sameKey = await unlockStorageKey('rahasia-lokal-123', config);
  assert.deepEqual(await decryptJson(envelope, sameKey), sample);

  const wrongKey = await unlockStorageKey('passphrase-salah', config);
  await assert.rejects(() => decryptJson(envelope, wrongKey), /Passphrase salah/);

  const tampered = { ...envelope, data: envelope.data.slice(0, 10) + (envelope.data[10] === 'A' ? 'B' : 'A') + envelope.data.slice(11) };
  await assert.rejects(() => decryptJson(tampered, key));

  await assert.rejects(() => createLockConfig('pendek'), /minimal 8/);
});

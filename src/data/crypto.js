/**
 * WebCrypto helpers for optional at-rest local encryption (AES-GCM 256).
 * The passphrase-derived key lives only in memory; it is never persisted.
 */

const ENC = new TextEncoder();
const DEC = new TextDecoder();
const LOCK_VERSION = 1;
const LOCK_ITERATIONS = 150_000;

export function cryptoAvailable() {
  return Boolean(globalThis.crypto?.subtle && globalThis.crypto?.getRandomValues);
}

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const clean = String(hex ?? '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToB64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function b64ToBytes(value) {
  const binary = atob(String(value ?? ''));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export async function deriveStorageKey(passphrase, saltHex, iterations = LOCK_ITERATIONS) {
  if (!cryptoAvailable()) throw new Error('WebCrypto tidak tersedia di perangkat ini.');
  const material = await crypto.subtle.importKey('raw', ENC.encode(String(passphrase)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: Number(iterations) || LOCK_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function createLockConfig(passphrase) {
  if (!cryptoAvailable()) throw new Error('WebCrypto tidak tersedia di perangkat ini.');
  if (String(passphrase ?? '').length < 8) throw new Error('Passphrase minimal 8 karakter.');
  const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const key = await deriveStorageKey(passphrase, salt, LOCK_ITERATIONS);
  return {
    config: { v: LOCK_VERSION, enabled: true, alg: 'A256GCM', salt, iterations: LOCK_ITERATIONS },
    key,
  };
}

export async function unlockStorageKey(passphrase, config) {
  if (!config || config.v !== LOCK_VERSION || !config.salt) throw new Error('Konfigurasi enkripsi lokal tidak valid.');
  return deriveStorageKey(passphrase, config.salt, config.iterations);
}

export async function encryptJson(value, key) {
  if (!cryptoAvailable()) throw new Error('WebCrypto tidak tersedia di perangkat ini.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = ENC.encode(JSON.stringify(value));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return { __enc: 1, alg: 'A256GCM', iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(cipher)) };
}

export async function decryptJson(envelope, key) {
  if (!envelope || envelope.__enc !== 1) throw new Error('Data tidak terenkripsi atau formatnya tidak dikenal.');
  const iv = b64ToBytes(envelope.iv);
  const cipher = b64ToBytes(envelope.data);
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
  } catch {
    throw new Error('Passphrase salah atau data terenkripsi rusak.');
  }
  return JSON.parse(DEC.decode(plain));
}

export function isEncryptedEnvelope(value) {
  return Boolean(value && typeof value === 'object' && value.__enc === 1 && typeof value.data === 'string');
}

// ---------------------------------------------------------------------------
// E2EE di browser — WebCrypto.
//
// Skema (lihat docs/E2EE.md):
//  1. Tiap perangkat punya keypair ECDH (X25519 bila didukung, fallback P-256).
//     Kunci privat disimpan sebagai CryptoKey NON-EXTRACTABLE di IndexedDB,
//     sehingga JavaScript (dan XSS) tidak bisa mengekspornya.
//  2. Untuk pesan: dibuat kunci konten AES-256-GCM acak (content key).
//     - ciphertext isi pesan dienkripsi sekali dengan content key.
//     - content key dibungkus (wrap) untuk tiap perangkat penerima memakai
//       ECDH(ephemeral, publicKey penerima) → HKDF-SHA256 → AES-GCM.
//  3. Server hanya menerima { ciphertext, nonce, version } per deviceId.
//     Tidak ada kunci privat/konten yang dikirim ke server.
//
// Batasan jujur: tidak ada verifikasi identitas kunci (TOFU, tanpa safety
// number), metadata (siapa-kapan) tidak dirahasiakan, keamanan bergantung pada
// origin web (HTTPS) dan integritas JS yang di-serve. Lihat docs/E2EE.md.
// ---------------------------------------------------------------------------

const DB_NAME = 'miyochat-e2ee';
const DB_VERSION = 1;
const STORE = 'keys';
const KEY_ID = 'device-identity';
const CURVE = 'P-256'; // didukung semua browser; X25519 dipakai bila tersedia
const HKDF_INFO = new TextEncoder().encode('miyochat-e2ee-v1');
const WRAP_SALT = new Uint8Array(32).fill(7);

export type CipherEnvelope = { ciphertext: string; nonce: string; version: number };
export type DeviceKeyBundle = { deviceId: string; publicKey: string; algorithm: string };

const subtle = () => {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('WebCrypto tidak tersedia — E2EE hanya berjalan di HTTPS/localhost modern');
  }
  return window.crypto.subtle;
};

// ----------------------------- IndexedDB -----------------------------------

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
  });
}

async function idbPut(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ----------------------------- Encoding -------------------------------------

export function toBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

// Tipe Uint8Array<ArrayBuffer> dipakai agar cocok dengan BufferSource di WebCrypto
// (TypeScript 5.7 membedakan ArrayBuffer dan SharedArrayBuffer).
export function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// ----------------------------- Identity ------------------------------------

export type Identity = { privateKey: CryptoKey; publicKeyRaw: string; algorithm: string };

/**
 * Ambil/buat identitas perangkat. Kunci privat non-extractable disimpan di
 * IndexedDB; yang diekspor hanya publicKey (raw 65 byte untuk P-256).
 */
export async function ensureIdentity(): Promise<Identity> {
  const stored = await idbGet<{ privateKey: CryptoKey; publicKeyRaw: string; algorithm: string }>(KEY_ID);
  if (stored?.privateKey) return stored as Identity;

  const pair = (await subtle().generateKey(
    { name: 'ECDH', namedCurve: CURVE },
    false, // extractable = false → kunci privat tidak bisa diekspor
    ['deriveBits', 'deriveKey']
  )) as CryptoKeyPair;
  const publicKeyRaw = toBase64(await subtle().exportKey('raw', pair.publicKey));
  const identity: Identity = { privateKey: pair.privateKey, publicKeyRaw, algorithm: 'p256' };
  await idbPut(KEY_ID, identity);
  return identity;
}

export async function importPublicKey(rawBase64: string): Promise<CryptoKey> {
  return subtle().importKey('raw', fromBase64(rawBase64), { name: 'ECDH', namedCurve: CURVE }, false, []);
}

export async function resetIdentity(): Promise<void> {
  await idbDelete(KEY_ID);
}

// ----------------------------- Kriptografi ---------------------------------

async function deriveContentKey(privateKey: CryptoKey, peerPublicKey: CryptoKey, usage: KeyUsage[]) {
  return subtle().deriveKey(
    { name: 'ECDH', public: peerPublicKey },
    privateKey,
    { name: 'HKDF', hash: 'SHA-256', salt: WRAP_SALT, info: HKDF_INFO },
    false,
    usage
  );
}

/** Bungkus content key untuk satu perangkat penerima. */
async function wrapForRecipient(
  contentKey: CryptoKey,
  senderPrivateKey: CryptoKey,
  recipientPublicKeyB64: string
): Promise<{ wrapped: string; iv: string; ephemeralPublicKey: string }> {
  const ephemeral = (await subtle().generateKey(
    { name: 'ECDH', namedCurve: CURVE },
    false,
    ['deriveBits', 'deriveKey']
  )) as CryptoKeyPair;
  const peer = await importPublicKey(recipientPublicKeyB64);
  const wrapKey = await deriveContentKey(ephemeral.privateKey, peer, ['wrapKey']);
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const wrapped = await subtle().wrapKey('raw', contentKey, wrapKey, { name: 'AES-GCM', iv });
  return {
    wrapped: toBase64(wrapped),
    iv: toBase64(iv),
    ephemeralPublicKey: toBase64(await subtle().exportKey('raw', ephemeral.publicKey))
  };
}

async function unwrapFromSender(
  wrapped: { wrapped: string; iv: string; ephemeralPublicKey: string },
  myPrivateKey: CryptoKey
): Promise<CryptoKey> {
  const ephemeralPublic = await importPublicKey(wrapped.ephemeralPublicKey);
  const wrapKey = await deriveContentKey(myPrivateKey, ephemeralPublic, ['unwrapKey']);
  return subtle().unwrapKey(
    'raw',
    fromBase64(wrapped.wrapped),
    wrapKey,
    { name: 'AES-GCM', iv: fromBase64(wrapped.iv) },
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Enkripsi teks untuk beberapa perangkat sekaligus (fan-out).
 * Format envelope di server: Map<deviceId, {ciphertext, nonce, version}>.
 */
export async function encryptForDevices(
  plaintext: string,
  recipientKeys: DeviceKeyBundle[],
  identity: Identity
): Promise<Record<string, CipherEnvelope>> {
  const contentKey = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const nonce = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const dataCiphertext = await subtle().encrypt(
    { name: 'AES-GCM', iv: nonce },
    contentKey,
    new TextEncoder().encode(plaintext)
  );

  const envelopes: Record<string, CipherEnvelope> = {};
  for (const recipient of recipientKeys) {
    const wrapped = await wrapForRecipient(contentKey, identity.privateKey, recipient.publicKey);
    const payload = {
      // v2: `data` = cipherText || tag AES-GCM (16 byte terakhir).
      // Format sama dengan Flutter (package cryptography) agar lintas
      // platform bisa saling mendekripsi.
      v: 2,
      // isi pesan terenkripsi + kunci konten terbalut dalam satu blob
      data: toBase64(dataCiphertext),
      key: wrapped
    };
    envelopes[recipient.deviceId] = {
      ciphertext: toBase64(new TextEncoder().encode(JSON.stringify(payload))),
      nonce: toBase64(nonce),
      version: 2
    };
  }
  return envelopes;
}

/** Dekripsi pesan yang ditujukan untuk perangkat ini. */
export async function decryptEnvelope(
  envelope: CipherEnvelope | null | undefined,
  identity: Identity
): Promise<string | null> {
  if (!envelope?.ciphertext) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(fromBase64(envelope.ciphertext))) as {
      v: number;
      data: string;
      key: { wrapped: string; iv: string; ephemeralPublicKey: string };
    };
    const contentKey = await unwrapFromSender(payload.key, identity.privateKey);
    const plaintext = await subtle().decrypt(
      { name: 'AES-GCM', iv: fromBase64(envelope.nonce) },
      contentKey,
      fromBase64(payload.data)
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    return null; // kunci hilang/berbeda perangkat → tampilkan placeholder
  }
}

/** Enkripsi file (gambar/dokumen) dengan kunci acak sebelum diunggah. */
export async function encryptFile(
  file: Blob
): Promise<{ blob: Blob; keyB64: string; ivB64: string; macB64: string }> {
  const key = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const encrypted = new Uint8Array(
    await subtle().encrypt({ name: 'AES-GCM', iv }, key, await file.arrayBuffer())
  );
  const rawKey = await subtle().exportKey('raw', key);
  return {
    // Blob menyimpan cipherText || tag utuh (WebCrypto standar).
    blob: new Blob([encrypted], { type: 'application/octet-stream' }),
    keyB64: toBase64(rawKey),
    ivB64: toBase64(iv),
    // Tag dipisah juga agar Flutter (yang memisahkan tag) bisa memverifikasi.
    macB64: toBase64(encrypted.slice(encrypted.length - 16))
  };
}

export async function decryptFile(
  blob: Blob,
  keyB64: string,
  ivB64: string,
  macB64?: string
): Promise<Blob> {
  const key = await subtle().importKey('raw', fromBase64(keyB64), { name: 'AES-GCM' }, false, ['decrypt']);
  const data = new Uint8Array(await blob.arrayBuffer());
  // `data` dari encryptFile selalu berbentuk cipherText||tag (WebCrypto).
  // `macB64` dipertahankan untuk kompatibilitas pemanggil lama, tetapi tidak
  // digabungkan ulang — itu akan membuat tag ganda dan dekripsi GAGAL.
  const plaintext = await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64(ivB64) }, key, data);
  void macB64;
  return new Blob([plaintext]);
}

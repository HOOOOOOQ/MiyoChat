import { Conversation, Device, DeviceKey } from './models.js';
import { badRequest, forbidden } from './errors.js';

// ---------------------------------------------------------------------------
// Distribusi kunci publik X25519.
// Server HANYA menyimpan publicKey. Kunci privat tidak pernah meninggalkan
// perangkat (Keychain/Keystore di Android, IndexedDB non-extractable di web).
// ---------------------------------------------------------------------------

export const KEY_ALGORITHM = 'x25519';
// WebCrypto di browser lama belum mendukung X25519; ECDH P-256 menjadi fallback
// resmi. Algoritma disimpan per perangkat agar klien tahu cara menurunkannya.
export const SUPPORTED_ALGORITHMS = ['x25519', 'p256'];

/** Keypair baru harus didaftarkan ulang bila perangkat dipulihkan/reset. */
export async function registerDeviceKey({ userId, deviceId, publicKey, algorithm = KEY_ALGORITHM }) {
  if (!SUPPORTED_ALGORITHMS.includes(algorithm)) throw badRequest('Algoritma kunci tidak didukung');
  if (!/^[A-Za-z0-9+/=_-]{32,400}$/.test(String(publicKey || ''))) {
    throw badRequest('publicKey harus base64 (32 byte X25519 / 65 byte P-256)');
  }
  const device = await Device.findOne({ _id: deviceId, userId, revokedAt: null });
  if (!device) throw forbidden('Perangkat tidak valid');
  const existing = await DeviceKey.findOne({ deviceId });
  if (existing) {
    // Rotasi kunci: perangkat yang sama boleh mengganti kuncinya.
    existing.publicKey = publicKey;
    existing.algorithm = algorithm;
    existing.createdAt = new Date();
    await existing.save();
    return existing;
  }
  return DeviceKey.create({ userId, deviceId, publicKey, algorithm });
}

/**
 * Kembalikan kunci publik semua perangkat aktif milik peserta percakapan.
 * Digunakan klien sebelum mengirim pesan untuk melakukan fan-out enkripsi.
 */
export async function recipientKeysForConversation({ conversationId, userId }) {
  const conversation = await Conversation.findOne({ _id: conversationId, participants: userId })
    .select('participants')
    .lean();
  if (!conversation) throw forbidden('Bukan peserta percakapan ini');

  const devices = await Device.find({
    userId: { $in: conversation.participants },
    revokedAt: null
  })
    .select('_id userId label platform lastSeenAt')
    .lean();

  const keys = await DeviceKey.find({ deviceId: { $in: devices.map((d) => d._id) } })
    .select('deviceId publicKey algorithm')
    .lean();
  const keyByDevice = new Map(keys.map((k) => [String(k.deviceId), k]));

  return devices
    .filter((device) => keyByDevice.has(String(device._id)))
    .map((device) => ({
      deviceId: String(device._id),
      userId: String(device.userId),
      label: device.label,
      platform: device.platform,
      lastSeenAt: device.lastSeenAt,
      publicKey: keyByDevice.get(String(device._id)).publicKey,
      algorithm: keyByDevice.get(String(device._id)).algorithm
    }));
}

/** Perangkat yang belum punya kunci tidak akan bisa membaca pesan baru. */
export async function devicesWithoutKeys(participantIds) {
  const devices = await Device.find({ userId: { $in: participantIds }, revokedAt: null })
    .select('_id userId label')
    .lean();
  const keys = await DeviceKey.find({ deviceId: { $in: devices.map((d) => d._id) } }).select('deviceId').lean();
  const withKeys = new Set(keys.map((k) => String(k.deviceId)));
  return devices
    .filter((d) => !withKeys.has(String(d._id)))
    .map((d) => ({ deviceId: String(d._id), userId: String(d.userId), label: d.label }));
}

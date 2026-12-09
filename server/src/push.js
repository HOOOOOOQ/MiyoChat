import admin from 'firebase-admin';
import { config, features } from './config.js';
import { DeviceToken, User } from './models.js';
import { isUserOnline } from './realtime.js';

// ---------------------------------------------------------------------------
// Push FCM. Isi notifikasi dibuat GENERIK karena server tidak bisa membaca
// isi pesan (E2EE). Bila FIREBASE_SERVICE_ACCOUNT_BASE64 kosong, modul ini
// tidak melakukan apa pun dan server tetap berjalan normal.
// ---------------------------------------------------------------------------

let app = null;
let initError = null;

function initialize() {
  if (app || initError) return app;
  if (!features.firebase) return null;
  try {
    const json = Buffer.from(config.firebaseServiceAccountBase64, 'base64').toString('utf8');
    const serviceAccount = JSON.parse(json);
    if (!serviceAccount.project_id || !serviceAccount.private_key) {
      throw new Error('service account tidak memiliki project_id/private_key');
    }
    app = admin.apps.length
      ? admin.app()
      : admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    console.log('[push] FCM aktif untuk project', serviceAccount.project_id);
    return app;
  } catch (error) {
    initError = error;
    console.warn('[push] FCM dinonaktifkan:', error.message);
    return null;
  }
}

export function pushEnabled() {
  return Boolean(initialize());
}

/**
 * Kirim notifikasi generik ke semua token milik user.
 * Dipanggil setelah pesan tersimpan; kegagalan push tidak boleh menggagalkan pesan.
 */
export async function sendGenericPush({ userId, conversationId, isFirstNewMessage = true }) {
  if (!pushEnabled()) return { sent: 0, skipped: 'disabled' };
  // Tidak perlu push bila penerima sedang online (notifikasi sudah muncul di app).
  if (isUserOnline(userId)) return { sent: 0, skipped: 'online' };

  try {
    const tokens = await DeviceToken.find({ userId }).select('token').lean();
    if (tokens.length === 0) return { sent: 0, skipped: 'no-tokens' };
    const sender = await User.findById(userId).select('username displayName').lean();

    const response = await admin.messaging().sendEachForMulticast({
      tokens: tokens.map((t) => t.token),
      notification: {
        title: 'MiyoChat',
        body: 'Pesan baru. Buka aplikasi untuk membacanya.'
      },
      data: {
        type: 'new_message',
        conversationId: String(conversationId),
        // hint sengaja tidak dikirim: isi pesan dilindungi E2EE.
        e2ee: 'true'
      },
      android: {
        priority: 'high',
        notification: {
          channelId: 'miyochat_messages',
          icon: 'ic_stat_miyo',
          color: '#8B5CF6',
          sound: 'default'
        }
      },
      apns: { payload: { aps: { sound: 'default', badge: 1 } } },
      // Notifikasi pesan berturut-turut menggantikan yang lama, bukan menumpuk.
      collapseKey: `conv-${conversationId}`
    });

    // Bersihkan token yang sudah tidak valid (uninstalled / token diputar).
    const stale = [];
    response.responses.forEach((r, index) => {
      if (!r.success) {
        const code = r.error?.code || '';
        if (['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(code)) {
          stale.push(tokens[index].token);
        }
      }
    });
    if (stale.length) {
      await DeviceToken.deleteMany({ token: { $in: stale } });
      console.log(`[push] menghapus ${stale.length} token kedaluwarsa`);
    }
    return { sent: response.successCount, failed: response.failureCount, sender: sender?.username };
  } catch (error) {
    console.error('[push] gagal mengirim:', error.message);
    return { sent: 0, error: error.message };
  }
}

export async function registerDeviceToken({ userId, deviceId, token, platform }) {
  const existing = await DeviceToken.findOne({ token });
  // Bila token FCM berpindah akun (logout lalu login akun lain), pindahkan kepemilikannya.
  if (existing && String(existing.userId) !== String(userId)) {
    existing.userId = userId;
    existing.deviceId = deviceId;
    existing.platform = platform;
    existing.lastUsedAt = new Date();
    existing.failureCount = 0;
    await existing.save();
    return existing;
  }
  return DeviceToken.findOneAndUpdate(
    { token },
    {
      $set: { userId, deviceId, platform, lastUsedAt: new Date() },
      $setOnInsert: { createdAt: new Date() }
    },
    { upsert: true, new: true }
  );
}

export async function unregisterDeviceToken({ userId, token }) {
  const result = await DeviceToken.deleteOne({ userId, token });
  return result.deletedCount > 0;
}

/** Dipakai hanya oleh tes/health check agar tidak ada koneksi menggantung. */
export async function shutdownPush() {
  if (app) {
    await app.delete().catch(() => {});
    app = null;
  }
}

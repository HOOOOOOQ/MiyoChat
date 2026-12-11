import { z } from 'zod';

// Semua skema input API. Angka/string dikonversi eksplisit supaya tidak ada
// kejutan tipe dari body JSON maupun query string.

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'ObjectId tidak valid');

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,20}$/, 'Username 3–20 karakter: a-z, 0-9, garis bawah');

// Payload E2EE: satu ciphertext AES-256-GCM base64 per perangkat penerima.
// `mac` = tag autentikasi GCM. Tanpa ini integritas pesan tidak bisa diuji
// dan pesan Flutter (yang memisahkan tag) tidak bisa didekripsi.
// Catatan: zod MEMBUANG field yang tidak dideklarasikan — karena itu `mac`
// harus ada di sini, kalau tidak server diam-diam menghapusnya.
export const cipherEnvelope = z.object({
  ciphertext: z.string().min(16).max(20000),
  nonce: z.string().min(8).max(64),
  mac: z.string().min(8).max(64).optional(),
  version: z.number().int().min(1).max(3).optional()
});

export const ciphertextMap = z.record(objectId, cipherEnvelope);

export const sendMessageSchema = z
  .object({
    conversationId: objectId,
    kind: z.enum(['text', 'media']).default('text'),
    ciphertexts: ciphertextMap.refine((map) => Object.keys(map).length > 0, {
      message: 'Minimal satu ciphertext perangkat diperlukan'
    }),
    clientMessageId: z.string().trim().min(6).max(80),
    hint: z.string().trim().max(140).optional(),
    hasMedia: z.boolean().optional()
  })
  .strict();

export const pairingCreateSchema = z
  .object({
    label: z.string().trim().max(60).optional(),
    platform: z.enum(['web', 'android', 'ios']).default('web')
  })
  .strict()
  .default({ label: undefined, platform: 'web' });

export const pairingPollSchema = z.object({
  secret: z.string().min(20).max(200)
});

export const pairingApproveSchema = z
  .object({
    token: z.string().min(10).max(200),
    label: z.string().trim().max(60).default('MiyoChat Web'),
    platform: z.enum(['web', 'android', 'ios']).default('web')
  })
  .strict();

export const registerDeviceSchema = z
  .object({
    label: z.string().trim().min(1).max(60),
    platform: z.enum(['android', 'ios', 'web']).default('android'),
    publicKey: z.string().min(32).max(400).optional(),
    algorithm: z.enum(['x25519', 'p256']).optional()
  })
  .strict();

export const googleAuthSchema = z
  .object({
    idToken: z.string().min(20).max(5000),
    device: z
      .object({
        label: z.string().trim().max(60).optional(),
        platform: z.enum(['android', 'ios', 'web']).default('android')
      })
      .strict()
      .optional()
  })
  .strict();

export const profileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80).optional(),
    about: z.string().trim().max(200).optional(),
    privacy: z
      .object({
        lastSeen: z.enum(['everyone', 'contacts', 'nobody']).optional(),
        profilePhoto: z.enum(['everyone', 'contacts', 'nobody']).optional(),
        about: z.enum(['everyone', 'contacts', 'nobody']).optional()
      })
      .strict()
      .optional()
  })
  .strict();

export const deviceTokenSchema = z
  .object({
    token: z.string().min(20).max(4096),
    platform: z.enum(['android', 'ios', 'web']).default('android')
  })
  .strict();

export const mediaSignSchema = z.object({ mediaId: objectId }).strict();

export const readReceiptSchema = z
  .object({
    conversationId: objectId,
    messageId: objectId.optional()
  })
  .strict();

export const typingSchema = z.object({
  conversationId: objectId,
  typing: z.boolean().default(true)
});

export const pubkeySchema = z.object({
  conversationId: objectId,
  devices: z.array(objectId).max(50).optional()
});

/** Ubah ZodError menjadi HttpError 400 (status yang benar, bukan 500). */
export function toHttpError(error) {
  if (error instanceof z.ZodError) {
    return Object.assign(new Error('Input tidak valid'), {
      status: 400,
      details: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message
      }))
    });
  }
  return error;
}

/** Router wrapper: meneruskan error Zod sebagai 400. */
export const withValidation = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch((error) => next(toHttpError(error)));

/** Middleware validasi body (opsional, dipakai bila route memilih gaya ini). */
export function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) return next(toHttpError(result.error));
    req.validated = result.data;
    next();
  };
}

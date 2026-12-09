import { Router } from 'express';
import { pairRateLimit } from '../middleware/rate-limits.js';
import { createPairing, pairingStatus, rejectPairing } from '../pairing.js';
import { pairingCreateSchema, pairingPollSchema, withValidation } from '../validate.js';
import { badRequest } from '../errors.js';

// ---------------------------------------------------------------------------
// Endpoint PUBLIK untuk QR pairing (browser belum punya akun).
// Dilindungi: rate limit ketat per IP + pollSecret terpisah dari token QR.
// ---------------------------------------------------------------------------

export const pairingRouter = Router();

pairingRouter.post(
  '/devices/pairing',
  pairRateLimit,
  withValidation(async (req, res) => {
    const body = pairingCreateSchema.parse(req.body ?? {});
    const pairing = await createPairing({
      ip: req.ip,
      label: body.label,
      platform: body.platform || 'web'
    });
    res.status(201).json(pairing);
  })
);

pairingRouter.get(
  '/devices/pairing/:token',
  pairRateLimit,
  withValidation(async (req, res) => {
    // Validasi dilakukan sebelum query DB: permintaan tanpa/secret salah
    // tidak boleh menyentuh database sama sekali.
    const { secret } = pairingPollSchema.parse(req.query ?? {});
    const result = await pairingStatus({ token: req.params.token, pollSecret: secret });
    res.json(result);
  })
);

/** Tolak dari sisi HP setelah scan, sebelum menyetujui. */
pairingRouter.post(
  '/devices/pairing/reject',
  pairRateLimit,
  withValidation(async (req, res) => {
    const token = String(req.body?.token || '');
    if (!token) throw badRequest('token wajib diisi');
    res.json(await rejectPairing({ token }));
  })
);

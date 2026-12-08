import mongoose from 'mongoose';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (message, details) => new HttpError(400, message, details);
export const unauthorized = (message = 'Tidak terautentikasi') => new HttpError(401, message);
export const forbidden = (message = 'Tidak diizinkan') => new HttpError(403, message);
export const notFound = (message = 'Data tidak ditemukan') => new HttpError(404, message);
export const conflict = (message) => new HttpError(409, message);
export const tooMany = (message = 'Terlalu banyak permintaan') => new HttpError(429, message);

/** Pastikan string adalah ObjectId 24-hex; mencegah CastError bocor sebagai 500. */
export function assertObjectId(value, label = 'id') {
  if (!mongoose.Types.ObjectId.isValid(String(value || '')) || String(value).length !== 24) {
    throw badRequest(`${label} tidak valid`);
  }
  return String(value);
}

/** Bungkus async handler agar error diteruskan ke error middleware. */
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

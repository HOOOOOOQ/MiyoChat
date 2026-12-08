import { z } from 'zod';
import { ciphertextMap, objectId } from './validate.js';
import { HttpError } from './errors.js';

// Skema payload untuk event WebSocket. Dipisah dari validate.js agar file
// route REST tetap ringkas dan mudah dibaca.

export const socketSchemas = {
  'chat:send': z
    .object({
      conversationId: objectId,
      kind: z.enum(['text', 'media']).default('text'),
      ciphertexts: ciphertextMap,
      clientMessageId: z.string().trim().min(6).max(80),
      hint: z.string().trim().max(140).optional(),
      hasMedia: z.boolean().optional()
    })
    .strict(),
  'message:delivered': z.object({ conversationId: objectId, messageId: objectId }).strict(),
  'message:read': z.object({ conversationId: objectId, messageId: objectId.optional() }).strict(),
  'conversation:read': z.object({ conversationId: objectId, messageId: objectId.optional() }).strict()
};

export const typingSchema = z.object({
  conversationId: objectId,
  typing: z.boolean().optional()
}).strict();

export function validateSocketPayload(event, data) {
  const schema = socketSchemas[event];
  if (!schema) throw new HttpError(400, `Event tidak didukung: ${event}`);
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(400, `${issue.path.join('.') || 'payload'}: ${issue.message}`);
  }
  return result.data;
}

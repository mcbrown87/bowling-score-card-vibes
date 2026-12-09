import { createHash } from 'node:crypto';
import { z } from 'zod';

export const inviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const unavailableInvite = 'This invite is unavailable. Ask an admin for a new link.';

export function hashInvite(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

// eBay's marketplace account deletion notifications. When an eBay user closes their account, eBay tells every app that
// has stored their data to delete it. Every eBay developer has to subscribe to these (or opt out) before using
// production keys. https://developer.ebay.com/develop/guides-v2/marketplace-user-account-deletion/marketplace-user-account-deletion

import { createHash } from 'node:crypto';

/*
 * The answer to eBay's check that we own the notification endpoint. eBay sends GET <endpoint>?challenge_code=...,
 * and we must reply { challengeResponse } with the SHA-256 of these three values joined in this exact order.
 *
 * @param {string} challengeCode The challenge_code query value
 * @param {string} verificationToken The token typed into the developer portal (EBAY_VERIFICATION_TOKEN)
 * @param {string} endpoint The endpoint URL typed into the developer portal (EBAY_NOTIFICATION_ENDPOINT), exactly as typed there
 * @returns {string} Lowercase hex
 */
export function challenge_response(challengeCode: string, verificationToken: string, endpoint: string): string {
  return createHash('sha256').update(challengeCode).update(verificationToken).update(endpoint).digest('hex');
}

export interface DeletedAccount {
  userId: string | null;
  username: string | null;
}

/*
 * Who a deletion notice is about. The notice looks like
 *   { metadata: { topic: 'MARKETPLACE_ACCOUNT_DELETION' }, notification: { data: { username, userId, eiasToken } } }
 *
 * @param {unknown} body The parsed request body
 * @returns {DeletedAccount | null} null if it isn't a deletion notice, or names nobody
 */
export function read_deletion_notice(body: unknown): DeletedAccount | null {
  if (typeof body !== 'object' || body === null) return null;
  const notification = (body as { notification?: unknown }).notification;
  if (typeof notification !== 'object' || notification === null) return null;
  const data = (notification as { data?: unknown }).data;
  if (typeof data !== 'object' || data === null) return null;

  const { userId, username } = data as { userId?: unknown; username?: unknown };
  const result: DeletedAccount = {
    userId: typeof userId === 'string' && userId !== '' ? userId : null,
    username: typeof username === 'string' && username !== '' ? username : null,
  };
  return result.userId === null && result.username === null ? null : result;
}

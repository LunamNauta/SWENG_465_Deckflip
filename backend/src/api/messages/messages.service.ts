// The rules for messages: only the buyer and the seller of a negotiation can read or write its chat.
// Data flow: messages.controller.ts -> here -> messages.repo.ts
// Throws MessageError for anything the user can act on. Anything else is a bug or a database failure (the controller answers 500)
import { logger } from '../../core/logger.ts';
import {
  db_add_message, db_count_recent, db_find_thread, db_list_messages, db_mark_read,
} from './messages.repo.ts';
import type { MessageKind } from './messages.repo.ts';

const log = logger('messages');

export const MAX_MESSAGE_LENGTH = 1500; // Matches the CHECK on order_messages.body

// At most this many messages from one person in this many seconds, across all their chats
const RATE_LIMIT_COUNT = 20;
const RATE_LIMIT_SECONDS = 300;

export class MessageError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'MessageError';
    this.status = status;
  }
}

// One message as the signed-in user sees it
export interface ChatMessage {
  id: number;
  mine: boolean;
  sender: string; // Username
  senderDisplayName: string | null; // What to show instead of the username, or null to show the username
  kind: MessageKind;
  body: string;
  createdAt: Date;
}

// The chat for the negotiation an offer belongs to, or 404. Someone else's negotiation is 404, the same as one that doesn't exist
async function thread_for(userId: number, offerId: number) {
  const thread = await db_find_thread(offerId);
  if (!thread || (thread.sellerId !== userId && thread.buyerId !== userId)) throw new MessageError(404, 'Offer not found.');
  return thread;
}

/*
 * The chat for a negotiation, oldest message first. Reading it marks what the other person wrote as read.
 *
 * @param {number} offerId Any offer in the negotiation. The screen sends the newest
 */
export async function list_messages(userId: number, offerId: number): Promise<ChatMessage[]> {
  const thread = await thread_for(userId, offerId);
  await db_mark_read(thread.rootId, userId);
  const rows = await db_list_messages(thread.rootId);
  return rows.map((row) => ({
    id: row.id, mine: row.senderId === userId, sender: row.sender, senderDisplayName: row.senderDisplayName, kind: row.kind, body: row.body, createdAt: row.createdAt,
  }));
}

export async function send_message(userId: number, offerId: number, kind: MessageKind, text: string): Promise<ChatMessage[]> {
  const body = text.trim();
  if (body === '') throw new MessageError(400, 'Write a message first.');
  if (body.length > MAX_MESSAGE_LENGTH) throw new MessageError(400, `Messages can be at most ${MAX_MESSAGE_LENGTH} characters.`);

  const thread = await thread_for(userId, offerId);
  if (await db_count_recent(userId, RATE_LIMIT_SECONDS) >= RATE_LIMIT_COUNT) {
    throw new MessageError(429, 'You are sending messages too fast. Wait a few minutes and try again.');
  }

  const id = await db_add_message(thread.rootId, userId, kind, body);
  log.info('Message sent', { messageId: id, rootId: thread.rootId, senderId: userId, kind });
  return await list_messages(userId, offerId);
}

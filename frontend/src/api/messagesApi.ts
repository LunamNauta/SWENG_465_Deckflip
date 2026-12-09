// Chat requests for the Offers screen. The unread count comes with each negotiation (Negotiation.unreadMessages)
// Each chat belongs to a negotiation. offerId is the negotiation's id (any offer in it works)
import { apiRequest } from './apiHelper';
import type { ChatMessage, MessageKind } from '../types/payments';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

// The chat, oldest first. Reading it marks the other person's messages as read
export async function listMessages(offerId: number): Promise<ChatMessage[]> {
  return (await apiRequest<{ messages: ChatMessage[] }>(`/api/messages?offerId=${offerId}`)).messages;
}

// Sends a message, or a shipping address (kind 'address'). Returns the whole chat
export async function sendMessage(offerId: number, kind: MessageKind, body: string): Promise<ChatMessage[]> {
  return (await apiRequest<{ messages: ChatMessage[] }>('/api/messages', 'POST', JSON_HEADERS, { offerId, kind, body })).messages;
}

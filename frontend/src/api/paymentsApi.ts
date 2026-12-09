// Payment requests for the Integrations screen (seller setup) and the Offers screen (buyer pays).
// Money moves on Stripe's own pages. These calls only get the address of the right page, and the caller sends the browser there
import { apiRequest } from './apiHelper';
import type { PaymentAccount } from '../types/payments';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

// Whether the user can receive payments. The backend asks Stripe again if they started but weren't finished
export function getPaymentAccount(): Promise<PaymentAccount> {
  return apiRequest<PaymentAccount>('/api/payments/account');
}

// Stripe's sign-up form for the seller: identity and bank details are typed there, never in Deckflip
export async function getPaymentSetupUrl(): Promise<string> {
  return (await apiRequest<{ url: string }>('/api/payments/account/onboarding', 'POST')).url;
}

// The seller's Stripe dashboard, where they see payouts and change their bank account
export async function getPaymentDashboardUrl(): Promise<string> {
  return (await apiRequest<{ url: string }>('/api/payments/account/dashboard', 'POST')).url;
}

// Stripe's payment page for an accepted offer. offerId is the negotiation's id. The price comes from the offer on the server
export async function getCheckoutUrl(offerId: number): Promise<string> {
  return (await apiRequest<{ url: string }>('/api/payments/checkout', 'POST', JSON_HEADERS, { offerId })).url;
}

// Asks the backend to check a waiting payment with Stripe, for when the buyer comes back from Stripe's page
export async function syncPayment(offerId: number): Promise<void> {
  await apiRequest<{ synced: boolean }>('/api/payments/sync', 'POST', JSON_HEADERS, { offerId });
}

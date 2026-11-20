// eBay's Account API: the seller's business policies. Every listing has to point at three of them, which hold the
// settings we don't ask about in Deckflip: shipping (carrier, cost, handling time), payment and returns.
// A seller makes them once in eBay Seller Hub, and picks which to use on the Integrations screen.
// https://developer.ebay.com/api-docs/sell/account/overview.html

import { ebay_request } from './client.ts';
import type { EbayEnvironment } from './constants.ts';

export interface PolicySummary {
  id: string;
  name: string;
  description: string | null;
}

export interface SellerPolicies {
  fulfillment: PolicySummary[]; // Shipping
  payment: PolicySummary[];
  returns: PolicySummary[];
}

const PROGRAM = 'SELLING_POLICY_MANAGEMENT';

interface RawPolicy {
  name?: unknown;
  description?: unknown;
}

// eBay names each list and id field after the policy type, e.g. fulfillmentPolicies[].fulfillmentPolicyId
function summarize(items: unknown, idField: string): PolicySummary[] {
  if (!Array.isArray(items)) return [];
  return (items as (RawPolicy & Record<string, unknown>)[]).flatMap((item) => {
    const id = item[idField];
    if (typeof id !== 'string' || typeof item.name !== 'string') return [];
    return [{ id, name: item.name, description: typeof item.description === 'string' && item.description !== '' ? item.description : null }];
  });
}

/*
 * Whether the seller uses eBay's business policies. Older accounts may not: eBay only lets the API read policies once
 * they've opted in, and the policies call fails until then.
 *
 * @returns {Promise<boolean>}
 */
export async function is_opted_in_to_policies(env: EbayEnvironment, token: string): Promise<boolean> {
  const body = await ebay_request<{ programs?: { programType?: unknown }[] }>({
    env, method: 'GET', path: '/sell/account/v1/program/get_opted_in_programs', token,
  });
  return (body?.programs ?? []).some((program) => program.programType === PROGRAM);
}

// Opts the seller in to business policies. It changes their eBay account, so it's only called when they press the button
export async function opt_in_to_policies(env: EbayEnvironment, token: string): Promise<void> {
  await ebay_request<unknown>({ env, method: 'POST', path: '/sell/account/v1/program/opt_in', token, body: { programType: PROGRAM } });
}

/*
 * The seller's shipping, payment and return policies for one marketplace.
 *
 * @throws {EbayApiError} If eBay refuses, e.g. the seller hasn't opted in (check is_opted_in_to_policies first)
 * @returns {Promise<SellerPolicies>}
 */
export async function list_policies(env: EbayEnvironment, token: string, marketplaceId: string): Promise<SellerPolicies> {
  const query = { marketplace_id: marketplaceId };
  const [fulfillment, payment, returns] = await Promise.all([
    ebay_request<{ fulfillmentPolicies?: unknown }>({ env, method: 'GET', path: '/sell/account/v1/fulfillment_policy', token, query }),
    ebay_request<{ paymentPolicies?: unknown }>({ env, method: 'GET', path: '/sell/account/v1/payment_policy', token, query }),
    ebay_request<{ returnPolicies?: unknown }>({ env, method: 'GET', path: '/sell/account/v1/return_policy', token, query }),
  ]);
  return {
    fulfillment: summarize(fulfillment?.fulfillmentPolicies, 'fulfillmentPolicyId'),
    payment: summarize(payment?.paymentPolicies, 'paymentPolicyId'),
    returns: summarize(returns?.returnPolicies, 'returnPolicyId'),
  };
}

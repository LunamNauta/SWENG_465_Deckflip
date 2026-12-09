// api/offers/offers.service.ts and offers.controller.ts: the rules of negotiating a sale.
//   - a buyer offers on a published card, never on their own, one open offer per card
//   - the person who did not make the newest offer answers it (accept, decline, counter); the maker may withdraw
//   - accepting declines every other waiting offer on the card, and no new offers are taken after that
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { answered, fake_req, fake_res } from '../helpers/http.ts';
import { mock_offers_data, reset_store, store, BUYER, BUYER2, SELLER, STRANGER } from '../helpers/offers-store.ts';
import { quiet_app } from '../helpers/mocks.ts';

const logs = await quiet_app();
mock_offers_data();
const service = await import('../../src/api/offers/offers.service.ts');
const controller = await import('../../src/api/offers/offers.controller.ts');

beforeEach(() => {
  reset_store();
  logs.length = 0;
});

const input = (amount = 40, overrides: Record<string, unknown> = {}) => ({
  sellerUsername: SELLER.username, tcgplayerId: 100, printing: 'Holofoil', amount, note: null, ...overrides,
});

async function rejection(promise: Promise<unknown>): Promise<{ status: number; message: string }> {
  try {
    await promise;
  }
  catch (err) {
    assert.ok(err instanceof service.OfferError, `expected an OfferError, got ${String(err)}`);
    return { status: err.status, message: err.message };
  }
  assert.fail('expected the call to be rejected');
}

describe('display names', () => {
  it('come with the negotiation, next to the usernames that identify each side', async () => {
    store.displayNames = { [SELLER.id]: 'Charizard Cove' };
    const negotiation = await service.make_offer(BUYER.id, input(40));
    assert.equal(negotiation.seller, 'seller');
    assert.equal(negotiation.sellerDisplayName, 'Charizard Cove');
    assert.equal(negotiation.buyer, 'buyer');
    assert.equal(negotiation.buyerDisplayName, null, 'no display name set, so the screens show the username');
  });
});

describe('making an offer', () => {
  it('opens a negotiation where it is the seller\'s turn', async () => {
    const negotiation = await service.make_offer(BUYER.id, input(40, { note: 'Can pick up Saturday' }));
    assert.equal(negotiation.status, 'pending');
    assert.equal(negotiation.amount, 40);
    assert.equal(negotiation.you, 'buyer');
    assert.equal(negotiation.yourTurn, false);
    assert.equal(negotiation.canWithdraw, true);
    assert.equal(negotiation.seller, 'seller');
    assert.equal(negotiation.buyer, 'buyer');
    assert.equal(negotiation.card.askingPrice, 50);
    assert.equal(negotiation.steps.length, 1);
    assert.equal(negotiation.steps[0]!.note, 'Can pick up Saturday');
  });

  it('shows the seller an offer waiting on them', async () => {
    await service.make_offer(BUYER.id, input());
    const [received] = await service.list_negotiations(SELLER.id, 'seller');
    assert.equal(received!.yourTurn, true);
    assert.equal(received!.canWithdraw, false);
    assert.equal(received!.you, 'seller');
  });

  it('refuses an offer to an unknown seller (404)', async () => {
    assert.deepEqual(await rejection(service.make_offer(BUYER.id, input(40, { sellerUsername: 'nobody' }))), { status: 404, message: 'No seller is named nobody.' });
  });

  it('refuses an offer on your own card (400)', async () => {
    const result = await rejection(service.make_offer(SELLER.id, input()));
    assert.equal(result.status, 400);
    assert.match(result.message, /own card/);
  });

  it('refuses a card the seller has not published (404)', async () => {
    assert.equal((await rejection(service.make_offer(BUYER.id, input(40, { tcgplayerId: 999 })))).status, 404);
    assert.equal((await rejection(service.make_offer(BUYER.id, input(40, { printing: 'Normal' })))).status, 404);
  });

  it('allows only one open offer per buyer per card (409), but other buyers may offer', async () => {
    await service.make_offer(BUYER.id, input(40));
    const second = await rejection(service.make_offer(BUYER.id, input(45)));
    assert.equal(second.status, 409);
    assert.match(second.message, /already have an open offer/);
    await service.make_offer(BUYER2.id, input(41)); // does not throw
  });

  it('allows a new offer after the old one was withdrawn or declined', async () => {
    const first = await service.make_offer(BUYER.id, input(40));
    await service.withdraw_offer(BUYER.id, first.id);
    const again = await service.make_offer(BUYER.id, input(42));
    assert.equal(again.status, 'pending');
  });

  it('takes no new offers once the seller accepted one on that card (409)', async () => {
    const first = await service.make_offer(BUYER.id, input(40));
    await service.accept_offer(SELLER.id, first.id);
    const late = await rejection(service.make_offer(BUYER2.id, input(60)));
    assert.equal(late.status, 409);
    assert.match(late.message, /already accepted/);
  });

  it('logs the offer', async () => {
    await service.make_offer(BUYER.id, input(40));
    assert.ok(logs.some((line) => line.message === 'Offer made' && line.level === 'info'));
  });
});

describe('answering an offer', () => {
  it('lets the seller accept, which ends the negotiation as accepted', async () => {
    const offer = await service.make_offer(BUYER.id, input(40));
    const accepted = await service.accept_offer(SELLER.id, offer.id);
    assert.equal(accepted.status, 'accepted');
    assert.equal(accepted.yourTurn, false);
    assert.equal(accepted.canWithdraw, false);
  });

  it('declines every other waiting offer on the card when one is accepted', async () => {
    const mine = await service.make_offer(BUYER.id, input(40));
    const theirs = await service.make_offer(BUYER2.id, input(45));
    await service.accept_offer(SELLER.id, theirs.id);
    assert.equal(store.offers.find((o) => o.id === mine.id)!.status, 'declined');
    assert.equal(store.offers.find((o) => o.id === theirs.id)!.status, 'accepted');
  });

  it('does not touch offers on a different card', async () => {
    store.published.push({ sellerId: SELLER.id, tcgplayerId: 200, printing: 'Normal', cardName: 'Pikachu', cardImage: null, price: 5 });
    const charizard = await service.make_offer(BUYER.id, input(40));
    const pikachu = await service.make_offer(BUYER.id, input(4, { tcgplayerId: 200, printing: 'Normal' }));
    await service.accept_offer(SELLER.id, charizard.id);
    assert.equal(store.offers.find((o) => o.id === pikachu.id)!.status, 'pending');
  });

  it('refuses a second acceptance on the same card (409)', async () => {
    const first = await service.make_offer(BUYER.id, input(40));
    const second = await service.make_offer(BUYER2.id, input(45));
    await service.accept_offer(SELLER.id, first.id); // declines the second automatically
    const result = await rejection(service.accept_offer(SELLER.id, second.id));
    assert.equal(result.status, 409);
    assert.match(result.message, /already declined/);
  });

  it('says an accept lost to another accept when both were pending (the race)', async () => {
    // Offer B is pending when the seller clicks accept, but A is accepted in the same instant
    const a = await service.make_offer(BUYER.id, input(40));
    const b = await service.make_offer(BUYER2.id, input(45));
    store.offers.find((o) => o.id === a.id)!.status = 'accepted'; // someone else's accept landed first, without declining b yet
    const result = await rejection(service.accept_offer(SELLER.id, b.id));
    assert.equal(result.status, 409);
    assert.match(result.message, /already accepted/);
  });

  it('lets only the person the offer was made to accept, decline or counter it', async () => {
    const offer = await service.make_offer(BUYER.id, input(40));
    for (const action of [service.accept_offer(BUYER.id, offer.id), service.decline_offer(BUYER.id, offer.id), service.counter_offer(BUYER.id, offer.id, 30, null)]) {
      const result = await rejection(action);
      assert.equal(result.status, 409);
      assert.match(result.message, /waiting on the other person/);
    }
    assert.equal(store.offers.find((o) => o.id === offer.id)!.status, 'pending');
  });

  it('treats someone else\'s offer exactly like one that does not exist (404), so ids cannot be probed', async () => {
    const offer = await service.make_offer(BUYER.id, input(40));
    const stranger = await rejection(service.accept_offer(STRANGER.id, offer.id));
    const missing = await rejection(service.accept_offer(STRANGER.id, 9999));
    assert.deepEqual(stranger, { status: 404, message: 'Offer not found.' });
    assert.deepEqual(stranger, missing);
    for (const action of [service.decline_offer(STRANGER.id, offer.id), service.withdraw_offer(STRANGER.id, offer.id), service.counter_offer(STRANGER.id, offer.id, 5, null)]) {
      assert.equal((await rejection(action)).status, 404);
    }
  });

  it('declines an offer, which ends it', async () => {
    const offer = await service.make_offer(BUYER.id, input(40));
    const declined = await service.decline_offer(SELLER.id, offer.id);
    assert.equal(declined.status, 'declined');
    assert.equal(declined.yourTurn, false);
  });

  it('refuses to answer an offer that is no longer pending (409), naming what happened to it', async () => {
    const offer = await service.make_offer(BUYER.id, input(40));
    await service.decline_offer(SELLER.id, offer.id);
    for (const action of [service.accept_offer(SELLER.id, offer.id), service.decline_offer(SELLER.id, offer.id), service.counter_offer(SELLER.id, offer.id, 30, null), service.withdraw_offer(BUYER.id, offer.id)]) {
      const result = await rejection(action);
      assert.equal(result.status, 409);
      assert.match(result.message, /already declined/);
    }
  });

  it('explains an update that lost a race: "already <status>" when it changed, or reload when it did not', async () => {
    const offer = await service.make_offer(BUYER.id, input(40));
    // The offer is read as pending, then the buyer withdraws it before the seller's decline runs
    const row = store.offers.find((o) => o.id === offer.id)!;
    const seen = { ...row };
    const original_find = store.offers.find.bind(store.offers);
    let reads = 0;
    store.offers.find = ((predicate: (o: typeof row) => boolean) => {
      reads += 1;
      return reads === 1 ? seen : original_find(predicate);
    }) as typeof store.offers.find;
    row.status = 'withdrawn';
    const result = await rejection(service.decline_offer(SELLER.id, offer.id));
    store.offers.find = original_find;
    assert.equal(result.status, 409);
    assert.match(result.message, /already withdrawn/);
  });
});

describe('countering', () => {
  it('marks the old offer countered and passes the turn to the other side', async () => {
    const first = await service.make_offer(BUYER.id, input(40));
    const counter = await service.counter_offer(SELLER.id, first.id, 46, 'Best I can do');
    assert.equal(counter.amount, 46);
    assert.equal(counter.id, 2);
    assert.equal(counter.rootId, first.id, 'the negotiation keeps its first offer id');
    assert.equal(counter.status, 'pending');
    assert.equal(counter.yourTurn, false); // the seller made it
    assert.equal(store.offers.find((o) => o.id === first.id)!.status, 'countered');
    assert.deepEqual(counter.steps.map((s) => [s.madeBy, s.amount, s.status]), [['buyer', 40, 'countered'], ['seller', 46, 'pending']]);
    assert.equal(counter.steps[1]!.note, 'Best I can do');
  });

  it('refuses a counter at the same amount, and points to accepting (400)', async () => {
    const first = await service.make_offer(BUYER.id, input(40));
    const result = await rejection(service.counter_offer(SELLER.id, first.id, 40, null));
    assert.equal(result.status, 400);
    assert.match(result.message, /accept/);
    assert.equal(store.offers.length, 1);
  });

  it('can go back and forth, and the buyer can accept the seller\'s counter', async () => {
    const first = await service.make_offer(BUYER.id, input(40));
    const second = await service.counter_offer(SELLER.id, first.id, 46, null);
    const third = await service.counter_offer(BUYER.id, second.id, 43, null);
    assert.equal(third.rootId, first.id);
    assert.equal(third.steps.length, 3);
    const accepted = await service.accept_offer(SELLER.id, third.id);
    assert.equal(accepted.status, 'accepted');
    assert.equal(accepted.amount, 43);
    assert.equal(accepted.steps.length, 3);
  });

  it('keeps one negotiation per chain in the list, not one per offer', async () => {
    const first = await service.make_offer(BUYER.id, input(40));
    await service.counter_offer(SELLER.id, first.id, 46, null);
    const list = await service.list_negotiations(BUYER.id, 'buyer');
    assert.equal(list.length, 1);
    assert.equal(list[0]!.steps.length, 2);
  });
});

describe('withdrawing', () => {
  it('lets the maker take back a waiting offer', async () => {
    const offer = await service.make_offer(BUYER.id, input(40));
    assert.equal((await service.withdraw_offer(BUYER.id, offer.id)).status, 'withdrawn');
  });

  it('does not let the other side withdraw (409), and points to declining', async () => {
    const offer = await service.make_offer(BUYER.id, input(40));
    const result = await rejection(service.withdraw_offer(SELLER.id, offer.id));
    assert.equal(result.status, 409);
    assert.match(result.message, /Decline/);
  });

  it('does not let a counter be withdrawn by the one it was made to', async () => {
    const first = await service.make_offer(BUYER.id, input(40));
    const counter = await service.counter_offer(SELLER.id, first.id, 46, null);
    assert.equal((await rejection(service.withdraw_offer(BUYER.id, counter.id))).status, 409);
    assert.equal((await service.withdraw_offer(SELLER.id, counter.id)).status, 'withdrawn');
  });
});

describe('listing negotiations', () => {
  it('shows each side only their own offers', async () => {
    await service.make_offer(BUYER.id, input(40));
    assert.equal((await service.list_negotiations(BUYER.id, 'buyer')).length, 1);
    assert.equal((await service.list_negotiations(BUYER2.id, 'buyer')).length, 0);
    assert.equal((await service.list_negotiations(STRANGER.id, 'seller')).length, 0);
    assert.equal((await service.list_negotiations(SELLER.id, 'seller')).length, 1);
  });

  it('puts the newest activity first', async () => {
    store.published.push({ sellerId: SELLER.id, tcgplayerId: 200, printing: 'Normal', cardName: 'Pikachu', cardImage: null, price: 5 });
    const older = await service.make_offer(BUYER.id, input(40));
    await service.make_offer(BUYER.id, input(4, { tcgplayerId: 200, printing: 'Normal' }));
    await service.decline_offer(SELLER.id, older.id); // the older negotiation now has the newest activity
    const list = await service.list_negotiations(BUYER.id, 'buyer');
    assert.deepEqual(list.map((n) => n.card.cardName), ['Charizard ex', 'Pikachu']);
  });

  it('adds the unread chat count', async () => {
    const offer = await service.make_offer(BUYER.id, input(40));
    store.unread.set(offer.rootId, 3);
    assert.equal((await service.list_negotiations(SELLER.id, 'seller'))[0]!.unreadMessages, 3);
  });
});

describe('canPay (when the buyer sees the Pay button)', () => {
  async function accepted(amount = 40) {
    const offer = await service.make_offer(BUYER.id, input(amount));
    return await service.accept_offer(SELLER.id, offer.id);
  }
  const buyer_view = async () => (await service.list_negotiations(BUYER.id, 'buyer'))[0]!;

  it('is true for the buyer of an accepted offer whose seller can be paid', async () => {
    await accepted();
    store.readySellers.add(SELLER.id);
    const view = await buyer_view();
    assert.equal(view.sellerAcceptsPayments, true);
    assert.equal(view.canPay, true);
  });

  it('is false while the offer is still pending or was declined', async () => {
    store.readySellers.add(SELLER.id);
    const offer = await service.make_offer(BUYER.id, input(40));
    assert.equal((await buyer_view()).canPay, false);
    await service.decline_offer(SELLER.id, offer.id);
    assert.equal((await buyer_view()).canPay, false);
  });

  it('is false when the seller has not set up payments', async () => {
    await accepted();
    const view = await buyer_view();
    assert.equal(view.sellerAcceptsPayments, false);
    assert.equal(view.canPay, false);
  });

  it('is false for the seller, who is the one being paid', async () => {
    await accepted();
    store.readySellers.add(SELLER.id);
    assert.equal((await service.list_negotiations(SELLER.id, 'seller'))[0]!.canPay, false);
  });

  it('is false once paid, and shows when', async () => {
    const offer = await accepted();
    store.readySellers.add(SELLER.id);
    const paidAt = new Date('2026-02-02T00:00:00Z');
    store.payments.push({ offerId: offer.id, status: 'paid', paidAt });
    const view = await buyer_view();
    assert.equal(view.canPay, false);
    assert.deepEqual(view.payment, { status: 'paid', paidAt });
  });

  it('stays true while a payment is only pending (the buyer may reopen the page)', async () => {
    const offer = await accepted();
    store.readySellers.add(SELLER.id);
    store.payments.push({ offerId: offer.id, status: 'pending', paidAt: null });
    const view = await buyer_view();
    assert.equal(view.canPay, true);
    assert.equal(view.payment?.status, 'pending');
  });

  it('is false below Stripe\'s $0.50 minimum', async () => {
    await accepted(0.49);
    store.readySellers.add(SELLER.id);
    assert.equal((await buyer_view()).canPay, false);
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('offers controller: checking the request', () => {
  const user = { userId: BUYER.id };
  async function post(body: unknown) {
    const res = fake_res(user);
    await controller.post_offer(fake_req({ body }) as never, res as never);
    return res;
  }
  const valid = { sellerUsername: 'seller', tcgplayerId: 100, printing: 'Holofoil', amount: 40 };

  it('makes the offer and answers 201 with the negotiation', async () => {
    const res = await post(valid);
    assert.equal(res.statusCode, 201);
    assert.equal((res.body as { amount: number }).amount, 40);
  });

  it('answers 400 for each missing or invalid field', async () => {
    const cases: [string, unknown][] = [
      ['sellerUsername', { ...valid, sellerUsername: '' }], ['sellerUsername', { ...valid, sellerUsername: 7 }],
      ['tcgplayerId', { ...valid, tcgplayerId: 0 }], ['tcgplayerId', { ...valid, tcgplayerId: '100' }], ['tcgplayerId', { ...valid, tcgplayerId: 2147483648 }],
      ['printing', { ...valid, printing: ' ' }],
      ['amount', { ...valid, amount: undefined }], ['amount', { ...valid, amount: '40' }], ['amount', { ...valid, amount: NaN }],
      ['amount', { ...valid, amount: 0 }], ['amount', { ...valid, amount: -5 }], ['amount', { ...valid, amount: 0.004 }], ['amount', { ...valid, amount: 100000 }],
      ['note', { ...valid, note: 5 }], ['note', { ...valid, note: 'x'.repeat(501) }],
    ];
    for (const [field, body] of cases) {
      const res = await post(body);
      assert.equal(res.statusCode, 400, `${field}: ${JSON.stringify(body)}`);
      assert.match((res.body as { error: string }).error, new RegExp(field), JSON.stringify(body));
    }
    assert.equal(store.offers.length, 0, 'nothing was saved');
  });

  it('rounds the amount to whole cents', async () => {
    assert.equal(((await post({ ...valid, amount: 42.499 })).body as { amount: number }).amount, 42.5);
    store.offers = [];
    assert.equal(((await post({ ...valid, amount: 0.01 })).body as { amount: number }).amount, 0.01);
    store.offers = [];
    assert.equal(((await post({ ...valid, amount: 99999.99 })).body as { amount: number }).amount, 99999.99);
  });

  it('trims the seller name, the printing and the note, and turns a blank note into none', async () => {
    const res = await post({ ...valid, sellerUsername: '  seller ', printing: ' Holofoil ', note: '   ' });
    assert.equal(res.statusCode, 201);
    assert.equal(store.offers[0]!.note, null);
  });

  it('passes a service error on with its own status and message', async () => {
    const res = await post({ ...valid, sellerUsername: 'nobody' });
    assert.deepEqual(answered(res), { status: 404, body: { error: 'No seller is named nobody.' } });
  });

  it('answers 500 with a generic message, and logs, for a failure that is not the user\'s doing', async () => {
    store.published = null as never; // makes the repo throw a TypeError
    const res = await post(valid);
    assert.deepEqual(answered(res), { status: 500, body: { error: 'Failed to make the offer.' } });
    assert.ok(logs.some((line) => line.level === 'error'));
  });

  it('lists only with box=received or box=sent', async () => {
    for (const box of [undefined, '', 'all', 'RECEIVED']) {
      const res = fake_res(user);
      await controller.get_offers(fake_req({ query: { box } }) as never, res as never);
      assert.equal(res.statusCode, 400, String(box));
    }
    const sent = fake_res(user);
    await controller.get_offers(fake_req({ query: { box: 'sent' } }) as never, sent as never);
    assert.equal(sent.statusCode, 200);
    assert.deepEqual(sent.body, { offers: [] });
  });

  it('rejects a bad :id on accept, decline, withdraw and counter (400)', async () => {
    for (const handler of [controller.post_accept, controller.post_decline, controller.post_withdraw, controller.post_counter]) {
      for (const id of ['0', '-1', 'abc', '1.5', '', '99999999999']) {
        const res = fake_res(user);
        await handler(fake_req({ params: { id }, body: { amount: 5 } }) as never, res as never);
        assert.equal(res.statusCode, 400, `${handler.name} ${id}`);
      }
    }
  });

  it('accept, decline, counter and withdraw reach the service through the user id from the token, never from the body', async () => {
    const offer = await service.make_offer(BUYER.id, input(40));
    const as_seller = { userId: SELLER.id };
    const counter = fake_res(as_seller);
    await controller.post_counter(fake_req({ params: { id: String(offer.id) }, body: { amount: 46, userId: BUYER.id } }) as never, counter as never);
    assert.equal(counter.statusCode, 201);
    assert.equal(store.offers.find((o) => o.id === 2)!.madeBy, 'seller');

    // The buyer (a different token) accepts the counter
    const accept = fake_res(user);
    await controller.post_accept(fake_req({ params: { id: '2' } }) as never, accept as never);
    assert.equal(accept.statusCode, 200);
    assert.equal((accept.body as { status: string }).status, 'accepted');
  });
});

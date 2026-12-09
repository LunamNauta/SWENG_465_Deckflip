// An in-memory copy of what api/offers/offers.repo.ts, messages.repo.ts and payments.repo.ts do for offers, so the
// offers service can be tested without a database. It follows the same rules as the SQL (see offers.repo.ts: every
// change checks the offer is still pending). The real SQL is checked against Postgres in test/integration/.
import { mock_src } from './mocks.ts';

export interface StoredOffer {
  id: number; sellerId: number; sellerUsername: string; sellerDisplayName: string | null; buyerId: number; buyerUsername: string; buyerDisplayName: string | null;
  tcgplayerId: number; printing: string; cardName: string; cardImage: string | null; askingPrice: number | null;
  amount: number; note: string | null; madeBy: 'buyer' | 'seller';
  status: 'pending' | 'accepted' | 'declined' | 'countered' | 'withdrawn';
  parentId: number | null; createdAt: Date; respondedAt: Date | null;
}

export const SELLER = { id: 1, username: 'seller' };
export const BUYER = { id: 2, username: 'buyer' };
export const BUYER2 = { id: 3, username: 'buyer2' };
export const STRANGER = { id: 4, username: 'stranger' };
const ALL_USERS = [SELLER, BUYER, BUYER2, STRANGER];

export const store = {
  offers: [] as StoredOffer[],
  nextId: 1,
  clock: Date.parse('2026-01-01T00:00:00Z'),
  published: [] as { sellerId: number; tcgplayerId: number; printing: string; cardName: string; cardImage: string | null; price: number | null }[],
  readySellers: new Set<number>(),
  payments: [] as { offerId: number; status: string; paidAt: Date | null }[],
  unread: new Map<number, number>(),
  displayNames: {} as Record<number, string>, // A user id's display name. A user without one shows their username
};

export function reset_store(): void {
  store.offers = [];
  store.nextId = 1;
  store.clock = Date.parse('2026-01-01T00:00:00Z');
  store.published = [{ sellerId: SELLER.id, tcgplayerId: 100, printing: 'Holofoil', cardName: 'Charizard ex', cardImage: null, price: 50 }];
  store.readySellers = new Set();
  store.payments = [];
  store.unread = new Map();
  store.displayNames = {};
}

const tick = (): Date => new Date((store.clock += 1000));
const name_of = (id: number): string => ALL_USERS.find((user) => user.id === id)!.username;
const same_card = (a: Pick<StoredOffer, 'sellerId' | 'tcgplayerId' | 'printing'>, b: Pick<StoredOffer, 'sellerId' | 'tcgplayerId' | 'printing'>): boolean =>
  a.sellerId === b.sellerId && a.tcgplayerId === b.tcgplayerId && a.printing === b.printing;

// Call once, before importing offers.service.ts
export function mock_offers_data(): void {
  mock_src('api/offers/offers.repo.ts', {
    db_find_user_id: async (username: string) => ALL_USERS.find((user) => user.username === username)?.id ?? null,

    db_find_published_card: async (sellerId: number, tcgplayerId: number, printing: string) => {
      const found = store.published.find((card) => card.sellerId === sellerId && card.tcgplayerId === tcgplayerId && card.printing === printing);
      return found ? { cardName: found.cardName, cardImage: found.cardImage, price: found.price } : null;
    },

    db_has_accepted_offer: async (sellerId: number, tcgplayerId: number, printing: string) =>
      store.offers.some((offer) => offer.status === 'accepted' && same_card(offer, { sellerId, tcgplayerId, printing })),

    db_create_offer: async (input: { sellerId: number; buyerId: number; tcgplayerId: number; printing: string; card: { cardName: string; cardImage: string | null; price: number | null }; amount: number; note: string | null }) => {
      // offers_one_pending: one open offer per buyer per card
      if (store.offers.some((offer) => offer.status === 'pending' && offer.buyerId === input.buyerId && same_card(offer, input))) {
        throw Object.assign(new Error('duplicate key value violates unique constraint "offers_one_pending"'), { code: '23505' });
      }
      const created = tick();
      const offer: StoredOffer = {
        id: store.nextId++, sellerId: input.sellerId, sellerUsername: name_of(input.sellerId), sellerDisplayName: store.displayNames[input.sellerId] ?? null,
        buyerId: input.buyerId, buyerUsername: name_of(input.buyerId), buyerDisplayName: store.displayNames[input.buyerId] ?? null,
        tcgplayerId: input.tcgplayerId, printing: input.printing, cardName: input.card.cardName, cardImage: input.card.cardImage, askingPrice: input.card.price,
        amount: input.amount, note: input.note, madeBy: 'buyer', status: 'pending', parentId: null, createdAt: created, respondedAt: null,
      };
      store.offers.push(offer);
      return offer.id;
    },

    db_get_offer: async (id: number) => store.offers.find((offer) => offer.id === id) ?? null,

    db_list_offers: async (userId: number, side: 'buyer' | 'seller') =>
      store.offers.filter((offer) => (side === 'seller' ? offer.sellerId : offer.buyerId) === userId),

    db_close_offer: async (id: number, status: 'declined' | 'withdrawn') => {
      const offer = store.offers.find((o) => o.id === id);
      if (!offer || offer.status !== 'pending') return null;
      offer.status = status;
      offer.respondedAt = tick();
      return offer.id;
    },

    // Accept a pending offer unless this card already has an accepted one, and decline every other pending offer on the card
    db_accept_offer: async (id: number) => {
      const offer = store.offers.find((o) => o.id === id);
      if (!offer || offer.status !== 'pending') return null;
      if (store.offers.some((o) => o.status === 'accepted' && same_card(o, offer))) return null;
      offer.status = 'accepted';
      offer.respondedAt = tick();
      for (const other of store.offers) {
        if (other.id !== id && other.status === 'pending' && same_card(other, offer)) {
          other.status = 'declined';
          other.respondedAt = tick();
        }
      }
      return offer.id;
    },

    db_counter_offer: async (id: number, amount: number, note: string | null, madeBy: 'buyer' | 'seller') => {
      const old = store.offers.find((o) => o.id === id);
      if (!old || old.status !== 'pending') return null;
      old.status = 'countered';
      old.respondedAt = tick();
      const counter: StoredOffer = { ...old, id: store.nextId++, amount, note, madeBy, status: 'pending', parentId: old.id, createdAt: tick(), respondedAt: null };
      store.offers.push(counter);
      return counter.id;
    },
  });

  mock_src('api/messages/messages.repo.ts', {
    db_unread_by_thread: async (_userId: number, rootIds: number[]) => new Map(rootIds.filter((id) => store.unread.has(id)).map((id) => [id, store.unread.get(id)!])),
  });

  mock_src('api/payments/payments.repo.ts', {
    db_payments_for_offers: async (offerIds: number[]) => store.payments.filter((payment) => offerIds.includes(payment.offerId)),
    db_ready_sellers: async (userIds: number[]) => new Set(userIds.filter((id) => store.readySellers.has(id))),
  });

  mock_src('integrations/stripe-connect.ts', { MIN_CHARGE_CENTS: 50 });
}

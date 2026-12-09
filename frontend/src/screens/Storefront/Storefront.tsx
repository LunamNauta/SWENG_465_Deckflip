// Storefront screen (public): one seller's published cards, at /u/<username>. The link works for anyone, signed in or not.
// Data flow: GET /api/storefronts/:username -> the seller's summary and their cards, newest first.
// Signed-in visitors can make an offer on a card (OfferDialog). Their own offers on this seller's cards come from
// GET /api/offers?box=sent, so each card shows where its offer stands instead of the button
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ApiError, apiRequest } from '../../api/apiHelper';
import { listOffers, OFFERS_CHANGED } from '../../api/offersApi';
import { useAuth } from '../../auth/AuthContext';
import { readSessionUser } from '../../auth/session';
import { PublicAvatar } from '../../util/avatar';
import { sellerName, shownName } from '../../util/names';
import { OfferDialog } from '../../components/OfferDialog';
import { ShareStorefront } from '../../components/ShareStorefront';
import { useUi } from '../../components/UiContext';
import type { Game } from '../../types/drafts';
import type { Negotiation } from '../../types/offers';
import type { Storefront as StorefrontData, StorefrontCard } from '../../types/storefronts';
import { largeImage } from '../../util/cardImage';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';
import { signInThenReturnTo } from '../../util/returnPath';
import { memberSince } from '../../util/storefronts';

const GAME_LABEL: Record<Game, string> = {
  Pokemon: 'Pokémon',
  Magic: 'Magic: The Gathering',
};

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

type Load =
  | { state: 'loading' }
  | { state: 'ready'; shop: StorefrontData }
  | { state: 'missing' } // No user has that username
  | { state: 'error'; message: string };

// Offers name a card by its TCGplayer id and printing, since inventory has no id per card
const cardKey = (tcgplayerId: number, printing: string): string => `${tcgplayerId}|${printing}`;

// The viewer's negotiation on each of this seller's cards. One that's still waiting wins over older, closed ones
function byCard(negotiations: Negotiation[], seller: string): Map<string, Negotiation> {
  const found = new Map<string, Negotiation>();
  for (const negotiation of negotiations) { // Newest activity first
    if (negotiation.seller !== seller) continue;
    const key = cardKey(negotiation.card.tcgplayerId, negotiation.card.printing);
    const kept = found.get(key);
    if (!kept || (kept.status !== 'pending' && negotiation.status === 'pending')) found.set(key, negotiation);
  }
  return found;
}

function Pills({ sites, label }: { sites: string[]; label: string }) {
  if (sites.length === 0) return null;
  return (
    <div className="pill-row" aria-label={label}>
      {sites.map((site) => <span key={site} className="pill">{site}</span>)}
    </div>
  );
}

// The bottom of a card: the Make an offer button, or where the viewer's offer stands
function OfferArea({ card, seller, isMine, mine, onOffer }: {
  card: StorefrontCard;
  seller: string;
  isMine: boolean;
  mine: Negotiation | undefined;
  onOffer: () => void;
}) {
  if (card.offerAccepted) {
    if (isMine) {
      return <p className="listing-offer is-accepted">You accepted an offer on this card. <Link to="/offers?box=received">View</Link></p>;
    }
    if (mine?.status === 'accepted') {
      return <p className="listing-offer is-accepted">{seller} accepted your offer of <strong>{money(mine.amount)}</strong>. <Link to="/offers?box=sent">View</Link></p>;
    }
    return <p className="listing-offer is-accepted">{seller} accepted an offer on this card, so it isn't taking new ones.</p>;
  }
  if (isMine) return null;
  if (mine?.status === 'pending' && mine.yourTurn) {
    return <p className="listing-offer is-turn">{seller} countered with <strong>{money(mine.amount)}</strong>. <Link to="/offers?box=sent">Review</Link></p>;
  }
  if (mine?.status === 'pending') {
    return <p className="listing-offer">Your offer of <strong>{money(mine.amount)}</strong> is waiting on {seller}. <Link to="/offers?box=sent">View</Link></p>;
  }
  return <button className="btn btn-primary listing-offer-btn" type="button" onClick={onOffer}>Make an offer</button>;
}

function ListingCard({ card, offerArea }: { card: StorefrontCard; offerArea: ReactNode }) {
  return (
    <li className="listing-card">
      <img
        className="listing-image"
        src={card.cardImage ? largeImage(card.cardImage) : PLACEHOLDER_IMAGE}
        alt={`${card.cardName} card`}
        loading="lazy"
        onError={(event) => {
          event.currentTarget.src = PLACEHOLDER_IMAGE;
        }}
      />
      <div className="listing-copy">
        <div>
          <p className="listing-name">{card.cardName}</p>
          <p className="cell-sub">{card.setName}{card.cardNumber ? ` · ${card.cardNumber}` : ''}</p>
        </div>
        {/* Printing and condition are labeled, so a 'Normal' printing isn't read as the card's condition */}
        <dl className="listing-facts">
          <dt>Condition</dt>
          <dd>{card.condition ?? 'Not given'}</dd>
          <dt>Printing</dt>
          <dd>{card.printing}</dd>
          <dt>Game</dt>
          <dd>{GAME_LABEL[card.game] ?? card.game}</dd>
        </dl>
        <p className="listing-price">
          {card.price !== null ? <strong>{money(card.price)}</strong> : <span>No price set</span>}
        </p>
        <Pills sites={card.marketplaces} label="Also listed on" />
        {offerArea}
      </div>
    </li>
  );
}

export function Storefront() {
  const { username = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { toast, setPage } = useUi();
  const { isAuthenticated } = useAuth();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [mine, setMine] = useState<Map<string, Negotiation>>(() => new Map());
  const [offering, setOffering] = useState<StorefrontCard | null>(null); // The card the offer dialog is open for
  const viewer = readSessionUser();

  // What to call the seller on screen: their display name once the storefront has loaded, else the username from the address
  const loadedShop = load.state === 'ready' ? load.shop : null;
  const sellerLabel = loadedShop ? shownName(loadedShop.username, loadedShop.displayName) : username;

  // This screen has no PageHeader, so it names itself for the browser tab and the phone's top bar
  useEffect(() => {
    document.title = `${sellerLabel} · Deck Flip`;
    setPage('Storefront');
  }, [sellerLabel, setPage]);

  useEffect(() => {
    let cancelled = false;
    setLoad({ state: 'loading' });
    apiRequest<StorefrontData>(`/api/storefronts/${encodeURIComponent(username)}`)
      .then((shop) => {
        if (!cancelled) setLoad({ state: 'ready', shop });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) setLoad({ state: 'missing' });
        else setLoad({ state: 'error', message: errorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [username]);

  const shopName = load.state === 'ready' ? load.shop.username : null;
  const isMine = shopName !== null && viewer?.username === shopName;

  // The viewer's own offers on this seller's cards, reloaded whenever an offer changes anywhere in the app
  useEffect(() => {
    if (!isAuthenticated || shopName === null || isMine) {
      setMine(new Map());
      return;
    }
    let cancelled = false;
    const reload = () => {
      listOffers('sent')
        .then((list) => {
          if (!cancelled) setMine(byCard(list, shopName));
        })
        .catch(() => {
          // The storefront still works without them. The Make an offer button shows, and the backend still stops duplicates
        });
    };
    reload();
    window.addEventListener(OFFERS_CHANGED, reload);
    return () => {
      cancelled = true;
      window.removeEventListener(OFFERS_CHANGED, reload);
    };
  }, [isAuthenticated, shopName, isMine]);

  function startOffer(card: StorefrontCard) {
    if (!isAuthenticated) {
      navigate('/signin', { state: signInThenReturnTo(location.pathname) });
      return;
    }
    setOffering(card);
  }

  function offerSent(negotiation: Negotiation) {
    setOffering(null);
    setMine((current) => new Map(current).set(cardKey(negotiation.card.tcgplayerId, negotiation.card.printing), negotiation));
    toast(`Offer of ${money(negotiation.amount)} sent to ${sellerName(negotiation)}.`);
  }

  const back = <Link className="public-back" to="/sellers">← All sellers</Link>;

  if (load.state !== 'ready') {
    return (
      <>
        {back}
        <section className="card public-panel">
          {load.state === 'loading' ? <p className="public-note">Loading {username}'s storefront…</p> : null}
          {load.state === 'missing' ? (
            <p className="public-note">
              No seller is named {username}. Check the link, or <Link to="/sellers">browse every seller</Link>.
            </p>
          ) : null}
          {load.state === 'error' ? <p className="public-note">Couldn't load this storefront: {load.message}</p> : null}
        </section>
      </>
    );
  }

  const { shop } = load;

  return (
    <>
      {back}
      <section className="card storefront-head">
        <PublicAvatar avatarUrl={shop.avatarUrl} name={sellerLabel} className="account-initials storefront-initials" />
        <div className="storefront-title">
          <p className="gate-kicker">{isMine ? 'YOUR STOREFRONT' : 'STOREFRONT'}</p>
          <h1>{sellerLabel}</h1>
          <p className="cell-sub">Member since {memberSince(shop.memberSince)}</p>
        </div>
        <ShareStorefront username={shop.username} label="Copy link" />
        <dl className="storefront-stats">
          <div>
            <dt>For sale</dt>
            <dd>{shop.cardCount} {shop.cardCount === 1 ? 'card' : 'cards'}</dd>
          </div>
          <div>
            <dt>Listed value</dt>
            <dd>{money(shop.totalValue)}</dd>
          </div>
          <div>
            <dt>Sells on</dt>
            <dd>{shop.marketplaces.length > 0 ? <Pills sites={shop.marketplaces} label="Sells on" /> : 'Deckflip only'}</dd>
          </div>
        </dl>
      </section>

      {shop.cards.length === 0 ? (
        <section className="card public-panel">
          <p className="public-note">
            {isMine
              ? "You haven't published any cards yet. Publish one from Drafts or the Scanner and it shows up here."
              : `${sellerLabel} hasn't published any cards yet.`}
          </p>
        </section>
      ) : (
        <ul className="listing-grid">
          {shop.cards.map((card, index) => (
            <ListingCard
              key={`${card.tcgplayerId}-${card.printing}-${index}`}
              card={card}
              offerArea={(
                <OfferArea
                  card={card}
                  seller={sellerLabel}
                  isMine={isMine}
                  mine={mine.get(cardKey(card.tcgplayerId, card.printing))}
                  onOffer={() => startOffer(card)}
                />
              )}
            />
          ))}
        </ul>
      )}

      <OfferDialog seller={shop.username} sellerName={sellerLabel} card={offering} onClose={() => setOffering(null)} onSent={offerSent} />
    </>
  );
}

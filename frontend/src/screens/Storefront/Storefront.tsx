// Storefront screen (public): one seller's published cards, at /u/<username>. The link works for anyone, signed in or not.
// Data flow: GET /api/storefronts/:username -> the seller's summary and their cards, newest first
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError, apiRequest } from '../../api/apiHelper';
import { initials, readSessionUser } from '../../auth/session';
import { ShareStorefront } from '../../components/ShareStorefront';
import type { Game } from '../../types/drafts';
import type { Storefront as StorefrontData, StorefrontCard } from '../../types/storefronts';
import { largeImage } from '../../util/cardImage';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';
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

function Pills({ sites, label }: { sites: string[]; label: string }) {
  if (sites.length === 0) return null;
  return (
    <div className="pill-row" aria-label={label}>
      {sites.map((site) => <span key={site} className="pill">{site}</span>)}
    </div>
  );
}

function ListingCard({ card }: { card: StorefrontCard }) {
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
      </div>
    </li>
  );
}

export function Storefront() {
  const { username = '' } = useParams();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const viewer = readSessionUser();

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
  const isMine = viewer?.username === shop.username;

  return (
    <>
      {back}
      <section className="card storefront-head">
        <span className="account-initials storefront-initials" aria-hidden="true">{initials(shop.username)}</span>
        <div className="storefront-title">
          <p className="gate-kicker">{isMine ? 'YOUR STOREFRONT' : 'STOREFRONT'}</p>
          <h1>{shop.username}</h1>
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
              : `${shop.username} hasn't published any cards yet.`}
          </p>
        </section>
      ) : (
        <ul className="listing-grid">
          {shop.cards.map((card, index) => <ListingCard key={`${card.tcgplayerId}-${card.printing}-${index}`} card={card} />)}
        </ul>
      )}
    </>
  );
}

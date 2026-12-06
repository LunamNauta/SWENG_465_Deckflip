// Sellers screen (public): every Deckflip seller with published cards. Anyone can open it, signed in or not.
// Data flow: GET /api/storefronts -> totals, the seller list, and a grid of their newest cards -> each links to /u/<username>
import { useEffect, useMemo, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { useAuth } from '../../auth/AuthContext';
import { initials } from '../../auth/session';
import { useUi } from '../../components/UiContext';
import type { PreviewCard, SellerList, SellerPreview } from '../../types/storefronts';
import { largeImage } from '../../util/cardImage';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';
import { memberSince, storefrontPath } from '../../util/storefronts';

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';
const BINDER_POCKETS = 4; // The backend sends each seller's 4 newest cards
const SHOWCASE_SIZE = 12;

type Sort = 'cards' | 'value' | 'newest' | 'name';

const SORTS: { value: Sort; label: string }[] = [
  { value: 'cards', label: 'Most cards' },
  { value: 'value', label: 'Highest listed value' },
  { value: 'newest', label: 'Newest members' },
  { value: 'name', label: 'Username, A to Z' },
];

function sortSellers(sellers: SellerPreview[], sort: Sort): SellerPreview[] {
  const sorted = [...sellers];
  if (sort === 'value') sorted.sort((a, b) => b.totalValue - a.totalValue);
  if (sort === 'newest') sorted.sort((a, b) => b.memberSince.localeCompare(a.memberSince));
  if (sort === 'name') sorted.sort((a, b) => a.username.localeCompare(b.username));
  return sorted; // 'cards' is the order the backend already sends
}

// Cards for the "For sale on Deckflip" grid: each seller's newest card first, then each one's second newest, and so on,
// so one seller with a big binder doesn't fill the whole grid
function showcase(sellers: SellerPreview[]): { card: PreviewCard; seller: string }[] {
  const picked: { card: PreviewCard; seller: string }[] = [];
  for (let round = 0; round < BINDER_POCKETS; round += 1) {
    for (const seller of sellers) {
      const card = seller.previewCards[round];
      if (card && picked.length < SHOWCASE_SIZE) picked.push({ card, seller: seller.username });
    }
  }
  return picked;
}

function cardImage(card: PreviewCard): string {
  return card.cardImage ? largeImage(card.cardImage) : PLACEHOLDER_IMAGE;
}

// An image that failed to load shows the plain card icon instead of a broken image
function showPlaceholder(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.src = PLACEHOLDER_IMAGE;
}

// A seller's newest cards, laid out like a binder page. Empty pockets fill the rest, so every seller's card lines up
function Binder({ cards }: { cards: PreviewCard[] }) {
  const shown = cards.slice(0, BINDER_POCKETS);
  return (
    <div className="binder" aria-hidden="true">
      {shown.map((card, index) => (
        <img key={`${card.tcgplayerId}-${index}`} className="binder-card" src={cardImage(card)} alt="" loading="lazy" onError={showPlaceholder} />
      ))}
      {Array.from({ length: BINDER_POCKETS - shown.length }, (_, index) => <span key={`pocket-${index}`} className="binder-pocket" />)}
    </div>
  );
}

function SellerCard({ seller }: { seller: SellerPreview }) {
  return (
    <Link className="seller-card" to={storefrontPath(seller.username)}>
      <Binder cards={seller.previewCards} />
      <div className="seller-top">
        <span className="account-initials seller-initials" aria-hidden="true">{initials(seller.username)}</span>
        <div className="seller-who">
          <p className="seller-name">{seller.username}</p>
          <p className="cell-sub">Member since {memberSince(seller.memberSince)}</p>
        </div>
      </div>
      <dl className="seller-stats">
        <div>
          <dt>For sale</dt>
          <dd>{seller.cardCount} {seller.cardCount === 1 ? 'card' : 'cards'}</dd>
        </div>
        <div>
          <dt>Listed value</dt>
          <dd>{money(seller.totalValue)}</dd>
        </div>
      </dl>
      {seller.marketplaces.length > 0 ? (
        <div className="pill-row" aria-label="Sells on">
          {seller.marketplaces.map((site) => <span key={site} className="pill">{site}</span>)}
        </div>
      ) : null}
      <span className="seller-cta">View storefront →</span>
    </Link>
  );
}

export function Sellers() {
  const navigate = useNavigate();
  const { isAuthenticated, loading } = useAuth();
  const { setPage } = useUi();
  const [sellers, setSellers] = useState<SellerPreview[] | null>(null); // null until loaded
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('cards');

  // This screen has no PageHeader, so it names itself for the browser tab and the phone's top bar
  useEffect(() => {
    document.title = 'Sellers · Deck Flip';
    setPage('Sellers');
  }, [setPage]);

  useEffect(() => {
    let cancelled = false;
    apiRequest<SellerList>('/api/storefronts')
      .then((data) => {
        if (!cancelled) setSellers(data.sellers);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Few enough sellers to filter and sort here instead of asking the backend
  const typed = query.trim().toLowerCase();
  const shown = useMemo(
    () => sortSellers((sellers ?? []).filter((seller) => seller.username.toLowerCase().includes(typed)), sort),
    [sellers, typed, sort],
  );
  const featured = useMemo(() => showcase(sellers ?? []), [sellers]);

  const totals = useMemo(() => {
    const list = sellers ?? [];
    return {
      sellers: list.length,
      cards: list.reduce((sum, seller) => sum + seller.cardCount, 0),
      // Added up in cents, so the total doesn't pick up floating point noise
      value: list.reduce((sum, seller) => sum + Math.round(seller.totalValue * 100), 0) / 100,
    };
  }, [sellers]);

  let message: string | null = null;
  if (error) message = `Couldn't load sellers: ${error}`;
  else if (sellers === null) message = 'Loading sellers…';
  else if (sellers.length === 0) message = 'No one has published a card yet. Sellers show up here once they publish their first one.';
  else if (shown.length === 0) message = `No seller's username contains "${query.trim()}".`;

  const ready = sellers !== null;

  return (
    <>
      <section className="sellers-top">
        <div className="public-hero">
          <p className="gate-kicker">DECKFLIP SELLERS</p>
          <h1>Browse sellers</h1>
          <p className="gate-lead">
            See the cards other Deckflip sellers have for sale, what they're asking, and where else they sell. No account needed.
          </p>
          {!loading && !isAuthenticated ? (
            <button className="btn btn-primary" type="button" onClick={() => navigate('/signup')}>Start selling on Deckflip</button>
          ) : null}
        </div>
        <dl className="sellers-totals" aria-label="Deckflip totals">
          <div>
            <dt>Sellers</dt>
            <dd>{ready ? totals.sellers : '–'}</dd>
          </div>
          <div>
            <dt>Cards for sale</dt>
            <dd>{ready ? totals.cards : '–'}</dd>
          </div>
          <div>
            <dt>Listed value</dt>
            <dd>{ready ? money(totals.value) : '–'}</dd>
          </div>
        </dl>
      </section>

      <section className="card public-panel">
        <div className="sellers-toolbar">
          <label className="search">
            <img src="/assets/search.svg" alt="" width={17} height={17} />
            <input
              id="seller-search"
              type="search"
              placeholder="Find a seller by username"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="sellers-sort" htmlFor="seller-sort">
            <span>Sort</span>
            <select id="seller-sort" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              {SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </div>
        {message ? <p className="public-note">{message}</p> : null}
        {shown.length > 0 ? (
          <ul className="seller-grid">
            {shown.map((seller) => (
              <li key={seller.username}>
                <SellerCard seller={seller} />
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {featured.length > 0 ? (
        <section className="sellers-showcase" aria-labelledby="showcase-title">
          <div className="section-head">
            <h2 id="showcase-title">For sale on Deckflip</h2>
            <p>The newest cards from each seller. Open one to see the rest of that seller's storefront.</p>
          </div>
          <ul className="showcase-grid">
            {featured.map(({ card, seller }, index) => (
              <li key={`${seller}-${card.tcgplayerId}-${index}`}>
                <Link className="showcase-link" to={storefrontPath(seller)}>
                  <img className="showcase-image" src={cardImage(card)} alt={`${card.cardName} card`} loading="lazy" onError={showPlaceholder} />
                  <span className="showcase-copy">
                    <span className="showcase-name">{card.cardName}</span>
                    <span className="showcase-meta">{card.printing}</span>
                    <span className="showcase-foot">
                      {card.price !== null ? <strong>{money(card.price)}</strong> : <span className="showcase-no-price">No price set</span>}
                      <span className="showcase-seller">from {seller}</span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

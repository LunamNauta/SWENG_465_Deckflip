// Sellers screen (public): every Deckflip seller with published cards. Anyone can open it, signed in or not.
// Data flow: GET /api/storefronts -> totals, the seller list, and a grid of their newest cards -> each links to /u/<username>
import { useEffect, useMemo, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { useAuth } from '../../auth/AuthContext';
import { PublicAvatar } from '../../util/avatar';
import { shownName } from '../../util/names';
import { useUi } from '../../components/UiContext';
import type { CardForSale, CardSearchResult, PreviewCard, SellerList, SellerPreview } from '../../types/storefronts';
import { largeImage } from '../../util/cardImage';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';
import { memberSince, storefrontPath } from '../../util/storefronts';

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';
const BINDER_POCKETS = 4; // The backend sends each seller's 4 newest cards
const SHOWCASE_SIZE = 12;

type Sort = 'cards' | 'value' | 'newest' | 'name';

// What the search box looks for: a seller by name, or a card that sellers have for sale
type Mode = 'sellers' | 'cards';
type CardSort = 'price-low' | 'price-high' | 'name';

const CARD_SORTS: { value: CardSort; label: string }[] = [
  { value: 'price-low', label: 'Price, low to high' },
  { value: 'price-high', label: 'Price, high to low' },
  { value: 'name', label: 'Card name, A to Z' },
];

const CARD_SEARCH_MIN = 2;    // The backend refuses anything shorter
const CARD_SEARCH_DELAY = 300; // Milliseconds after the last keystroke before asking the backend

const SORTS: { value: Sort; label: string }[] = [
  { value: 'cards', label: 'Most cards' },
  { value: 'value', label: 'Highest listed value' },
  { value: 'newest', label: 'Newest members' },
  { value: 'name', label: 'Name, A to Z' },
];

function sortSellers(sellers: SellerPreview[], sort: Sort): SellerPreview[] {
  const sorted = [...sellers];
  if (sort === 'value') sorted.sort((a, b) => b.totalValue - a.totalValue);
  if (sort === 'newest') sorted.sort((a, b) => b.memberSince.localeCompare(a.memberSince));
  if (sort === 'name') sorted.sort((a, b) => shownName(a.username, a.displayName).localeCompare(shownName(b.username, b.displayName)));
  return sorted; // 'cards' is the order the backend already sends
}

// Cards for the "For sale on Deckflip" grid: each seller's newest card first, then each one's second newest, and so on,
// so one seller with a big binder doesn't fill the whole grid
function showcase(sellers: SellerPreview[]): { card: PreviewCard; seller: string; label: string }[] {
  const picked: { card: PreviewCard; seller: string; label: string }[] = [];
  for (let round = 0; round < BINDER_POCKETS; round += 1) {
    for (const seller of sellers) {
      const card = seller.previewCards[round];
      if (card && picked.length < SHOWCASE_SIZE) picked.push({ card, seller: seller.username, label: shownName(seller.username, seller.displayName) });
    }
  }
  return picked;
}

// Cards that sellers have for sale, in the order picked. A card with no price goes last either way
function sortCards(cards: CardForSale[], sort: CardSort): CardForSale[] {
  const sorted = [...cards];
  const byPrice = (a: CardForSale, b: CardForSale, direction: 1 | -1) => {
    if (a.price === null && b.price === null) return 0;
    if (a.price === null) return 1;
    if (b.price === null) return -1;
    return (a.price - b.price) * direction;
  };
  if (sort === 'price-low') sorted.sort((a, b) => byPrice(a, b, 1));
  if (sort === 'price-high') sorted.sort((a, b) => byPrice(a, b, -1));
  if (sort === 'name') sorted.sort((a, b) => a.cardName.localeCompare(b.cardName) || byPrice(a, b, 1));
  return sorted;
}

function cardImage(card: { cardImage: string | null }): string {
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
        <PublicAvatar avatarUrl={seller.avatarUrl} name={shownName(seller.username, seller.displayName)} className="account-initials seller-initials" />
        <div className="seller-who">
          <p className="seller-name">{shownName(seller.username, seller.displayName)}</p>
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
  const [mode, setMode] = useState<Mode>('sellers');
  const [cardSort, setCardSort] = useState<CardSort>('price-low');
  const [found, setFound] = useState<CardForSale[] | null>(null); // null until the search for the typed words comes back
  const [searchError, setSearchError] = useState<string | null>(null);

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

  // Card search: ask the backend once the user stops typing. Cards are searched on the backend because the Sellers list only
  // carries each seller's four newest cards. A search that's been replaced by newer typing is dropped when it comes back
  const cardText = query.trim();
  const cardSearching = mode === 'cards' && cardText.length >= CARD_SEARCH_MIN;
  useEffect(() => {
    if (!cardSearching) {
      setFound(null);
      setSearchError(null);
      return;
    }
    let cancelled = false;
    setFound(null);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      apiRequest<CardSearchResult>(`/api/storefronts/search/cards?q=${encodeURIComponent(cardText)}`)
        .then((data) => {
          if (!cancelled) setFound(data.cards);
        })
        .catch((err: unknown) => {
          if (!cancelled) setSearchError(errorMessage(err));
        });
    }, CARD_SEARCH_DELAY);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cardSearching, cardText]);

  const foundSorted = useMemo(() => sortCards(found ?? [], cardSort), [found, cardSort]);

  // Few enough sellers to filter and sort here instead of asking the backend
  const typed = query.trim().toLowerCase();
  const shown = useMemo(
    () => sortSellers((sellers ?? []).filter((seller) => `${seller.username} ${seller.displayName ?? ''}`.toLowerCase().includes(typed)), sort),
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
  else if (shown.length === 0) message = `No seller's name contains "${query.trim()}".`;

  // What to say under the search box in card mode
  let cardMessage: string | null = null;
  if (mode === 'cards') {
    if (cardText.length < CARD_SEARCH_MIN) cardMessage = 'Type a card name, set or number to see who is selling it.';
    else if (searchError) cardMessage = `Couldn't search cards: ${searchError}`;
    else if (found === null) cardMessage = 'Searching…';
    else if (found.length === 0) cardMessage = `No seller has a card matching "${cardText}" for sale right now.`;
    else cardMessage = `${found.length} ${found.length === 1 ? 'card' : 'cards'} for sale matching "${cardText}"${found.length >= 60 ? '. Showing the 60 cheapest, so add a word to narrow it down' : ''}.`;
  }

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
          <div className="segmented" role="group" aria-label="Search for">
            {(['sellers', 'cards'] as const).map((option) => (
              <button
                key={option}
                type="button"
                className={mode === option ? 'is-on' : undefined}
                aria-pressed={mode === option}
                onClick={() => setMode(option)}
              >
                {option === 'sellers' ? 'Sellers' : 'Cards'}
              </button>
            ))}
          </div>
          <label className="search">
            <img src="/assets/search.svg" alt="" width={17} height={17} />
            <span className="sr-only">{mode === 'sellers' ? 'Find a seller by name' : 'Search cards for sale'}</span>
            <input
              id="seller-search"
              type="search"
              autoComplete="off"
              placeholder={mode === 'sellers' ? 'Find a seller by name' : 'Search cards for sale, e.g. charizard obsidian'}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {mode === 'sellers' ? (
            <label className="sellers-sort" htmlFor="seller-sort">
              <span>Sort</span>
              <select id="seller-sort" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                {SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          ) : (
            <label className="sellers-sort" htmlFor="card-sort">
              <span>Sort</span>
              <select id="card-sort" value={cardSort} onChange={(event) => setCardSort(event.target.value as CardSort)}>
                {CARD_SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          )}
        </div>
        {mode === 'cards' ? (
          <>
            {cardMessage ? <p className="public-note" role="status" aria-live="polite">{cardMessage}</p> : null}
            {foundSorted.length > 0 ? (
              <ul className="showcase-grid card-results">
                {foundSorted.map((card, index) => (
                  <li key={`${card.seller}-${card.tcgplayerId}-${card.printing}-${index}`}>
                    <Link className="showcase-link" to={storefrontPath(card.seller)}>
                      <img className="showcase-image" src={cardImage(card)} alt={`${card.cardName} card`} loading="lazy" onError={showPlaceholder} />
                      <span className="showcase-copy">
                        <span className="showcase-name">{card.cardName}</span>
                        <span className="showcase-meta">
                          {[card.setName, card.printing, card.condition].filter((part) => part).join(' · ')}
                        </span>
                        <span className="showcase-foot">
                          {card.price !== null ? <strong>{money(card.price)}</strong> : <span className="showcase-no-price">No price set</span>}
                          <span className="showcase-seller">from {shownName(card.seller, card.sellerDisplayName)}</span>
                        </span>
                        {card.offerAccepted ? <span className="pill pill-amber">Offer accepted</span> : null}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
        {mode === 'sellers' && message ? <p className="public-note">{message}</p> : null}
        {mode === 'sellers' && shown.length > 0 ? (
          <ul className="seller-grid">
            {shown.map((seller) => (
              <li key={seller.username}>
                <SellerCard seller={seller} />
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {mode === 'sellers' && featured.length > 0 ? (
        <section className="sellers-showcase" aria-labelledby="showcase-title">
          <div className="section-head">
            <h2 id="showcase-title">For sale on Deckflip</h2>
            <p>The newest cards from each seller. Open one to see the rest of that seller's storefront.</p>
          </div>
          <ul className="showcase-grid">
            {featured.map(({ card, seller, label }, index) => (
              <li key={`${seller}-${card.tcgplayerId}-${index}`}>
                <Link className="showcase-link" to={storefrontPath(seller)}>
                  <img className="showcase-image" src={cardImage(card)} alt={`${card.cardName} card`} loading="lazy" onError={showPlaceholder} />
                  <span className="showcase-copy">
                    <span className="showcase-name">{card.cardName}</span>
                    <span className="showcase-meta">{card.printing}</span>
                    <span className="showcase-foot">
                      {card.price !== null ? <strong>{money(card.price)}</strong> : <span className="showcase-no-price">No price set</span>}
                      <span className="showcase-seller">from {label}</span>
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

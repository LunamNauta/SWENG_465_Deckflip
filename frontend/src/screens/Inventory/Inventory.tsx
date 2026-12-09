// Inventory screen: the cards the user saved. Drafts are published from here, and clicking a card opens its page.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../components/PageHeader';
import { EmptyState, Notice, SkeletonRows, Spinner } from '../../components/Feedback';
import { useUi } from '../../components/UiContext';
import { Icon } from '../../components/Icon';
import type { Inventory, InvCard, Game, Status } from '../../types/inventories';
import type { PricingCard } from '../../types/publisher';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';

type GameFilter = 'All games' | Game;
type StatusFilter = 'Any status' | Status;
type GradeFilter = 'All conditions' | 'Graded' | 'Raw';
type PriceFilter = 'Any price' | 'Under $100' | 'Under $500' | '$500 or more';

const GAME_LABEL: Record<Game, string> = {
  Pokemon: 'Pokémon',
  Magic: 'Magic: The Gathering',
};

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

// The Editor stores a graded card's grade as e.g. 'PSA 10', and a raw card's grade as its condition ('Near Mint')
const GRADING_AUTHORITIES = ['PSA', 'BGS', 'CGC'];
const isGraded = (grade: string): boolean => GRADING_AUTHORITIES.some((authority) => grade.startsWith(`${authority} `));

// The backend stores the status in lowercase ('draft'), the screen uses 'Draft'
const statusOf = (status: string | undefined): Status =>
  (status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Draft') as Status;

// GET /api/inventory/me answers 404 with this message until the user has saved their first card. That's an empty list, not an error
const isNoInventory = (message: string): boolean => message.toLowerCase().includes('no inventory yet');

function gameLabel(game: Game): string {
  return GAME_LABEL[game] ?? game;
}

const STATUS_PILL: Record<Status, string> = {
  Draft: 'pill-amber',
  Published: 'pill-green',
  Sold: 'pill-purple',
};

// One inventory row per user, holding a parallel array per field, so card i is index i of each array
function toCards(inventory: Inventory | null | undefined): InvCard[] {
  return inventory?.cardId?.map((_, i) => ({
    cardId: String(inventory.cardId?.[i] ?? ''),
    name: inventory.cardName?.[i] ?? '',
    setName: inventory.setName?.[i] ?? '',
    cardNumber: inventory.cardNumber?.[i] ?? '',
    printing: inventory.printing?.[i] ?? '',
    image: inventory.cardImage?.[i] ?? '',
    game: (inventory.game?.[i] as Game) ?? 'Pokemon',
    grade: inventory.grade?.[i] ?? '',
    value: inventory.value?.[i] ?? 0,
    status: statusOf(inventory.status?.[i]),
    sites: inventory.sites?.[i] ?? [],
  })) ?? [];
}

export function Inventory() {
  const navigate = useNavigate();
  const { toast, confirm } = useUi();
  const searchRef = useRef<HTMLInputElement>(null);
  const [inv, setInv] = useState<InvCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [game, setGame] = useState<GameFilter>('All games');
  const [status, setStatus] = useState<StatusFilter>('Any status');
  const [grade, setGrade] = useState<GradeFilter>('All conditions');
  const [price, setPrice] = useState<PriceFilter>('Any price');
  const [removing, setRemoving] = useState<InvCard | null>(null); // The card being removed. One at a time

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    // One inventory row per user, holding a parallel array per field, so card i is index i of each array
    apiRequest<Inventory>('/api/inventory/me')
      .then((inventory) => {
        if (!cancelled) {
          setInv(toCards(inventory));
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = errorMessage(err);
        if (!isNoInventory(message)) setLoadError(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Ctrl / Cmd + K jumps to the search box
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const visible = useMemo(() => inv.filter((card) => {
    const haystack = `${card.name} ${card.setName} ${card.cardNumber ?? ''}`.toLowerCase();
    const matchesQuery = haystack.includes(query.trim().toLowerCase());
    const matchesGame = game === 'All games' || card.game === game;
    const graded = isGraded(card.grade);
    const matchesPrice = price === 'Any price'
      || (price === 'Under $100' && card.value < 100)
      || (price === 'Under $500' && card.value < 500)
      || (price === '$500 or more' && card.value >= 500);
    const matchesGrade = grade === 'All conditions'
      || (grade === 'Graded' && graded)
      || (grade === 'Raw' && !graded);
    const matchesStatus = status === 'Any status' || card.status === status;
    return matchesQuery && matchesGame && matchesGrade && matchesPrice && matchesStatus;
  }), [inv, query, game, grade, price, status]);

  const filtering = query.trim() !== '' || game !== 'All games' || grade !== 'All conditions' || price !== 'Any price' || status !== 'Any status';

  function clearFilters() {
    setQuery('');
    setGame('All games');
    setGrade('All conditions');
    setPrice('Any price');
    setStatus('Any status');
  }

  // A draft goes on to Pricing, then the Publisher. The inventory knows the card by its TCGplayer id, which is all Pricing needs
  function publishCard(card: InvCard) {
    const pricingCard: PricingCard = {
      game: card.game,
      cardName: card.name,
      setName: card.setName,
      cardNumber: card.cardNumber ?? '',
      printing: card.printing,
      tcgplayerId: Number(card.cardId),
      cardsightId: null,
    };
    navigate('/pricing', { state: { card: pricingCard } });
  }

  // Takes one card out of the inventory. This does not end a listing on a marketplace
  async function removeCard(card: InvCard) {
    const sites = card.sites.length > 0 ? card.sites.join(', ') : null;
    const sure = await confirm({
      title: `Remove ${card.name}?`,
      message: sites
        ? `It comes out of your inventory. Any live listing on ${sites} stays up until you end it there.`
        : 'It comes out of your inventory, along with its unpublished draft. This cannot be undone.',
      confirmLabel: 'Remove card',
      tone: 'danger',
    });
    if (!sure) return;

    setRemoving(card);
    try {
      // position is where the card sits in your inventory, so the copy you picked is the one that goes if you own it twice
      const updated = await apiRequest<Inventory>('/api/inventory/remove', 'DELETE', { 'Content-Type': 'application/json' }, {
        cardId: Number(card.cardId),
        position: inv.indexOf(card) + 1,
        printing: card.printing, // So the card's unpublished draft goes with it
      });
      setInv(toCards(updated));
      toast(`Removed ${card.name} from your inventory.`, 'success');
    }
    catch (err) {
      toast(`Could not remove card: ${errorMessage(err)}`, 'error');
      // The list may be out of date (the card was already removed somewhere else), so load it again
      setAttempt((n) => n + 1);
    }
    finally {
      setRemoving(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Inventory management"
        subtitle="Every card you've saved. Publish a draft from here, or open a card to see its price history, change its price, or mark it sold."
      />
      <div className="card toolbar">
        <div className="search-row">
          <label className="search">
            <Icon name="search" size={17} />
            <input
              ref={searchRef}
              type="search"
              aria-label="Search your inventory"
              placeholder="Search by card, set, or collector number…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <kbd>Ctrl K</kbd>
          </label>
          <button className="btn btn-primary" type="button" onClick={() => navigate('/scanner')}>
            <Icon name="plus" size={16} />Add card
          </button>
        </div>
        <div className="filters">
          <div className="field">
            <label htmlFor="filter-condition">Condition</label>
            <select id="filter-condition" value={grade} onChange={(event) => setGrade(event.target.value as GradeFilter)}>
              <option>All conditions</option>
              <option>Graded</option>
              <option>Raw</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-game">Trading card game</label>
            <select id="filter-game" value={game} onChange={(event) => setGame(event.target.value as GameFilter)}>
              <option>All games</option>
              <option value="Magic">Magic: The Gathering</option>
              <option value="Pokemon">Pokémon</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-status">Status</label>
            <select id="filter-status" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
              <option>Any status</option>
              <option>Draft</option>
              <option>Published</option>
              <option>Sold</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-price">Price</label>
            <select id="filter-price" value={price} onChange={(event) => setPrice(event.target.value as PriceFilter)}>
              <option>Any price</option>
              <option>Under $100</option>
              <option>Under $500</option>
              <option>$500 or more</option>
            </select>
          </div>
        </div>
      </div>

      <section className="card dlist-card" aria-busy={loading}>
        <div className="dlist-toolbar">
          <h2 aria-live="polite">{loading ? 'Loading cards…' : `${visible.length} card${visible.length === 1 ? '' : 's'}`}</h2>
          {filtering && !loading ? (
            <button className="btn btn-ghost btn-sm" type="button" onClick={clearFilters}><Icon name="x" size={14} />Clear filters</button>
          ) : (
            <span>Click a card for its price trend</span>
          )}
        </div>

        {loading ? <SkeletonRows label="Loading inventory" /> : null}

        {loadError ? (
          <div className="dlist-pad">
            <Notice
              tone="error"
              title="Could not load your inventory"
              action={<button className="btn btn-sm" type="button" onClick={() => setAttempt((n) => n + 1)}><Icon name="refresh" size={14} />Try again</button>}
            >
              {loadError}
            </Notice>
          </div>
        ) : null}

        {!loading && !loadError && visible.length === 0 ? (
          filtering ? (
            <EmptyState
              icon="filter"
              title="No cards match"
              action={<button className="btn" type="button" onClick={clearFilters}>Clear filters</button>}
            >
              Try a different search, or clear the filters to see everything.
            </EmptyState>
          ) : (
            <EmptyState
              icon="box"
              title="No cards yet"
              action={<button className="btn btn-primary" type="button" onClick={() => navigate('/scanner')}><Icon name="scan" size={16} />Scan your first card</button>}
            >
              Add a card, then click it to see how its price has moved.
            </EmptyState>
          )
        ) : null}

        {visible.length > 0 ? (
          <ul className="dlist dlist-inventory">
            <li className="dlist-head" aria-hidden="true">
              <span className="c-main">Card</span>
              <span className="c-tcg">Game / printing</span>
              <span className="c-grade">Condition</span>
              <span className="c-price">Price</span>
              <span className="c-sites">Listed on</span>
              <span className="c-status">Status</span>
              <span className="c-action" />
            </li>
            {visible.map((card, index) => {
              const busy = removing === card;
              return (
                <li
                  key={`${card.cardId}-${inv.indexOf(card)}`} // The same card can be in the inventory twice
                  className={busy ? 'dlist-row is-link is-removing' : 'dlist-row is-link'}
                  style={{ '--i': Math.min(index, 12) } as React.CSSProperties}
                >
                  <div className="c-main inventory-card">
                    <img className="card-thumb" src={card.image || PLACEHOLDER_IMAGE} alt="" loading="lazy" />
                    <div>
                      {/* The whole row is the hit area (see .row-hit::after), but only this button takes focus */}
                      <button className="row-hit" type="button" onClick={() => navigate(`/inventory/${card.cardId}`)}>
                        <span className="cell-title">{card.name}</span>
                        <span className="cell-sub">{card.setName}{card.cardNumber ? ` · ${card.cardNumber}` : ''}</span>
                      </button>
                    </div>
                  </div>
                  <span className="c-tcg">
                    <span className="cell-muted">{gameLabel(card.game)}</span>
                    <span className="cell-sub">{card.printing}</span>
                  </span>
                  <span className="c-grade"><span className="pill pill-cyan">{card.grade || 'Ungraded'}</span></span>
                  <span className="c-price money">{card.value > 0 ? money(card.value) : '—'}</span>
                  <span className="c-sites">
                    {card.sites.length > 0
                      ? card.sites.map((site) => <span key={site} className="pill">{site}</span>)
                      : <span className="cell-muted">Not listed</span>}
                  </span>
                  <span className="c-status"><span className={`pill ${STATUS_PILL[card.status] ?? ''}`}>{card.status}</span></span>
                  <span className="c-action">
                    {card.status === 'Draft' ? (
                      <button
                        className="btn btn-primary btn-sm row-publish"
                        type="button"
                        aria-label={`Publish ${card.name}`}
                        disabled={removing !== null}
                        onClick={() => publishCard(card)}
                      >
                        <Icon name="tag" size={14} />Publish
                      </button>
                    ) : null}
                    <button
                      className="icon-btn row-remove"
                      type="button"
                      aria-label={`Remove ${card.name} from your inventory`}
                      title="Remove from inventory"
                      disabled={removing !== null}
                      onClick={() => void removeCard(card)}
                    >
                      {busy ? <Spinner /> : <Icon name="trash" size={16} />}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
    </>
  );
}

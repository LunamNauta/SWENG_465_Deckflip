// Inventory screen: the cards the user saved. Click a card to open its price history page.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../components/PageHeader';
import type { Inventory, InvCard, Game, Status} from '../../types/inventories';
import { errorMessage } from '../../util/errorHelpers';

type GameFilter = 'All games' | Game;
type StatusFilter = 'Any status' | Status
type GradeFilter = 'All conditions' | 'Graded' | 'Raw';
type PriceFilter = 'Any listed price' | 'Below $100.00' | 'Below $500.00' | 'Over $500.00';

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
  return GAME_LABEL[game];
}

export function Inventory() {
  const navigate = useNavigate();
  const [inv, setInv] = useState<InvCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [game, setGame] = useState<GameFilter>('All games');
  const [status, setStatus] = useState<StatusFilter>('Any status');
  const [grade, setGrade] = useState<GradeFilter>('All conditions');
  const [price, setPrice] = useState<PriceFilter>('Any listed price');

  useEffect(() => {
    let cancelled = false;
    // One inventory row per user, holding a parallel array per field, so card i is index i of each array
    apiRequest<Inventory>('/api/inventory/me')
      .then((inventory) => {
        if (!cancelled) {
          const cards: InvCard[] = inventory?.cardId?.map((_, i) => ({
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
          setInv(cards);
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
  }, []);

  const visible = useMemo(() => inv.filter((card) => {
    const haystack = `${card.name} ${card.setName} ${card.cardNumber ?? ''}`.toLowerCase();
    const matchesQuery = haystack.includes(query.trim().toLowerCase());
    const matchesGame = game === 'All games' || card.game === game;
    const graded = isGraded(card.grade);
    const matchesPrice = price === 'Any listed price' 
      || (price === 'Below $100.00' && (card.value < 100))
      || (price === 'Below $500.00' && (card.value < 500))
      || (price === 'Over $500.00' && (card.value >= 500));
    const matchesGrade = grade === 'All conditions'
      || (grade === 'Graded' && graded)
      || (grade === 'Raw' && !graded);
    const matchesStatus = status === 'Any status' || card.status === status;
    return matchesQuery && matchesGame && matchesGrade && matchesPrice && matchesStatus;
  }), [inv, query, game, grade, price, status]);

  return (
    <>
      <PageHeader
        title="Inventory management"
        subtitle="Click a card to open its price history."
      />
      <div className="card toolbar">
        <div className="search-row">
          <label className="search">
            <img src="/assets/search.svg" alt="" width={17} height={17} />
            <input
              type="search"
              placeholder="Search by card, set, or collector number…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <kbd>⌘ K</kbd>
          </label>
          <button className="btn btn-primary" type="button" onClick={() => navigate('/scanner')}>
            <img src="/assets/plus.svg" alt="" width={16} height={16} />Add card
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
            <label htmlFor="filter-status">Price</label>
            <select id="filter-status" value={price} onChange={(event) => setPrice(event.target.value as PriceFilter)}>
              <option>Any listed price</option>
              <option>Below $100.00</option>
              <option>Below $500.00</option>
              <option>Over $500.00</option>
            </select>
          </div>
        </div>
      </div>
      <section className="card table-card">
        <div className="summary">
          <span style={{ color: 'var(--text)', fontSize: 13, fontWeight: 700 }}>
            {loading ? 'Loading cards…' : `${visible.length} card${visible.length === 1 ? '' : 's'}`}
          </span>
          <span>Click a card for its price trend</span>
        </div>
        {loadError ? <p className="trend-empty">Could not load inventory: {loadError}</p> : null}
        {!loading && !loadError && visible.length === 0 ? (
          <p className="trend-empty" style={{ padding: '16px' }}>No cards yet. Add a card, then click it to see how its price has moved.</p>
        ) : null}
        {visible.length > 0 ? (
          <div className="table-head inventory-grid">
            <span>CARD</span><span>TCG</span><span>PRINTING</span><span>CONDITION</span><span>PRICE</span><span>LISTED SITES</span>
          </div>
        ) : null}
        {visible.map((card, index) => (
          <div
            key={`${card.cardId}-${index}`} // The same card can be in the inventory twice
            className="table-row inventory-grid"
            tabIndex={0}
            role="button"
            onClick={() => navigate(`/inventory/${card.cardId}`)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                navigate(`/inventory/${card.cardId}`);
              }
            }}
          >
            <div className="inventory-card">
              <img
                className="card-thumb"
                src={card.image || PLACEHOLDER_IMAGE}
                alt={`${card.name} card`}
              />
              <div>
                <p className="cell-title">{card.name}</p>
                <p className="cell-sub">{card.setName}{card.cardNumber ? ` · ${card.cardNumber}` : ''}</p>
              </div>
            </div>
            <span style={{ color: 'var(--muted)', fontSize: 12 }}>{gameLabel(card.game)}</span>
            <span style={{ color: 'var(--muted)', fontSize: 12 }}>{card.printing}</span>
            <span>
              <span className="pill pill-cyan">
                <img src="/assets/dot-cyan.svg" alt="" width={6} height={6} />
                {card.grade || 'Ungraded'}
              </span>
            </span>
            <span style={{ color: 'var(--muted)', fontSize: 12 }}>${card.value}</span>
            {card.sites?.[0] &&
              card.sites.map((site, index) => (
                <span key={index}>
                  <span className="pill pill-rose">
                    <img src="/assets/dot-rose.svg" alt="" width={6} height={6} />
                    {site}
                  </span>
                </span>
              ))}
          </div>
        ))}
      </section>
    </>
  );
}

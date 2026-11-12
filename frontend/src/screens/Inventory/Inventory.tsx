// Inventory screen: the cards the user saved. Click a card to open its price history page.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../components/PageHeader';
import type { Draft, Game } from '../../types/drafts';
import { errorMessage } from '../../util/errorHelpers';

type GameFilter = 'All games' | Game;
type GradeFilter = 'All conditions' | 'Graded' | 'Raw';

const GAME_LABEL: Record<Game, string> = {
  Pokemon: 'Pokémon',
  Magic: 'Magic: The Gathering',
};

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

function gameLabel(game: Game): string {
  return GAME_LABEL[game];
}

export function Inventory() {
  const navigate = useNavigate();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [game, setGame] = useState<GameFilter>('All games');
  const [grade, setGrade] = useState<GradeFilter>('All conditions');

  useEffect(() => {
    let cancelled = false;
    apiRequest<Draft[]>('/api/drafts/getUserDrafts')
      .then((data) => {
        if (!cancelled) {
          setDrafts(data);
          setLoadError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(() => drafts.filter((card) => {
    const haystack = `${card.cardName} ${card.setName} ${card.cardNumber ?? ''}`.toLowerCase();
    const matchesQuery = haystack.includes(query.trim().toLowerCase());
    const matchesGame = game === 'All games' || card.game === game;
    const graded = card.gradingAuthority !== 'None';
    const matchesGrade = grade === 'All conditions'
      || (grade === 'Graded' && graded)
      || (grade === 'Raw' && !graded);
    return matchesQuery && matchesGame && matchesGrade;
  }), [drafts, query, game, grade]);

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
            <span>CARD</span><span>TCG</span><span>PRINTING</span><span>CONDITION</span>
          </div>
        ) : null}
        {visible.map((card) => (
          <div
            key={card.id}
            className="table-row inventory-grid"
            tabIndex={0}
            role="button"
            onClick={() => navigate(`/inventory/${card.id}`)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                navigate(`/inventory/${card.id}`);
              }
            }}
          >
            <div className="inventory-card">
              <img
                className="card-thumb"
                src={card.imageUrl ?? PLACEHOLDER_IMAGE}
                alt={`${card.cardName} card`}
              />
              <div>
                <p className="cell-title">{card.cardName}</p>
                <p className="cell-sub">{card.setName}{card.cardNumber ? ` · ${card.cardNumber}` : ''}</p>
              </div>
            </div>
            <span style={{ color: 'var(--muted)', fontSize: 12 }}>{gameLabel(card.game)}</span>
            <span style={{ color: 'var(--muted)', fontSize: 12 }}>{card.printing}</span>
            <span>
              <span className="pill pill-cyan">
                <img src="/assets/dot-cyan.svg" alt="" width={6} height={6} />
                {card.gradingAuthority !== 'None' ? `${card.gradingAuthority} ${card.grade}` : card.condition}
              </span>
            </span>
          </div>
        ))}
      </section>
    </>
  );
}

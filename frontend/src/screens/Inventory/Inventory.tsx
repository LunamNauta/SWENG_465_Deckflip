// Inventory screen: the cards the user saved, and each card's price history when one is clicked
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../GlobalComponents/PageHeader';
import { formatMove, last7Days, shortDate, TrendLine } from '../../GlobalComponents/TrendChart';
import type { Draft, Game } from '../../types/drafts';
import type { CardPriceTrend } from '../../types/market';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';

type GameFilter = 'All games' | Game;
type GradeFilter = 'All conditions' | 'Graded' | 'Raw';

const GAME_LABEL: Record<Game, string> = {
  Pokemon: 'Pokémon',
  Magic: 'Magic: The Gathering',
};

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
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [trends, setTrends] = useState<CardPriceTrend | null>(null);
  const [trendsError, setTrendsError] = useState<string | null>(null);
  const [trendsLoading, setTrendsLoading] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    apiRequest<Draft[]>('/api/drafts/getUserDrafts')
      .then((data) => {
        if (!cancelled) setDrafts(data);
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

  const cardPoints = useMemo(
    () => last7Days(trends?.card.points ?? []),
    [trends]
  );
  const cardValues = cardPoints.map((point) => point.marketPrice);
  const latestCard = cardPoints[cardPoints.length - 1];

  function openCard(card: Draft) {
    const id = ++requestId.current;
    setSelectedId(card.id);
    setTrends(null);
    setTrendsError(null);

    if (card.tcgplayerId == null) {
      setTrendsLoading(false);
      setTrendsError('This card was saved without a TCGplayer id, so there is no price history for it.');
      return;
    }

    setTrendsLoading(true);
    const params = new URLSearchParams({ tcgplayerId: String(card.tcgplayerId) });
    apiRequest<CardPriceTrend>(`/api/market/trends?${params}`)
      .then((data) => {
        if (requestId.current === id) setTrends(data);
      })
      .catch((err: unknown) => {
        if (requestId.current === id) setTrendsError(errorMessage(err));
      })
      .finally(() => {
        if (requestId.current === id) setTrendsLoading(false);
      });
  }

  return (
    <>
      <PageHeader
        title="Inventory management"
        subtitle="Click a card to see its market price on each of the last 7 days."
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
          <p className="trend-empty">No cards yet. Add a card, then click it to see how its price has moved.</p>
        ) : null}
        {visible.length > 0 ? (
          <div className="table-head inventory-grid">
            <span>CARD</span><span>TCG</span><span>PRINTING</span><span>CONDITION</span>
          </div>
        ) : null}
        {visible.map((card) => (
          <div
            key={card.id}
            className={selectedId === card.id ? 'table-row inventory-grid is-selected' : 'table-row inventory-grid'}
            tabIndex={0}
            role="button"
            onClick={() => openCard(card)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openCard(card);
              }
            }}
          >
            <div>
              <p className="cell-title">{card.cardName}</p>
              <p className="cell-sub">{card.setName}{card.cardNumber ? ` · ${card.cardNumber}` : ''}</p>
            </div>
            <span style={{ color: 'var(--muted)', fontSize: 12 }}>{gameLabel(card.game)}</span>
            <span>{card.printing}</span>
            <span>
              <span className="pill pill-cyan">
                <img src="/assets/dot-cyan.svg" alt="" width={6} height={6} />
                {card.gradingAuthority !== 'None' ? `${card.gradingAuthority} ${card.grade}` : card.condition}
              </span>
            </span>
          </div>
        ))}
      </section>
      {selectedId !== null ? (
        <section className="trend-panel" aria-live="polite">
          <article className="card chart-card">
            <div className="chart-head">
              <div>
                <h2>{trends?.card.name ?? 'Card price'}</h2>
                <p>
                  {latestCard ? `${money(latestCard.marketPrice)} latest` : 'Each daily market price'}
                  {cardPoints.length > 0 ? ` · ${cardPoints.length} days` : ''}
                  {trends ? ` · ${trends.card.printing}` : ''}
                </p>
              </div>
              {cardValues.length > 0 ? (
                <span className={cardValues.length > 1 && cardValues[cardValues.length - 1]! < cardValues[0]! ? 'trend-change down' : 'up'}>{formatMove(cardValues)}</span>
              ) : null}
            </div>
            {trendsLoading ? <p className="trend-empty">Loading each day's price…</p> : null}
            {trendsError ? <p className="trend-empty">{trendsError}</p> : null}
            {!trendsLoading && !trendsError && trends ? (
              <TrendLine
                points={cardPoints.map((point) => ({ date: point.date, value: point.marketPrice }))}
                stroke="var(--cyan)"
                empty="No daily prices for this card in the last 7 days. History is available for cards with a market price of at least $1."
              />
            ) : null}
            {cardPoints.length > 0 ? (
              <div className="legend">
                <span className="pill pill-cyan"><img src="/assets/dot-cyan.svg" alt="" width={6} height={6} />{shortDate(cardPoints[0]!.date)} – {shortDate(cardPoints[cardPoints.length - 1]!.date)}</span>
              </div>
            ) : null}
          </article>
        </section>
      ) : null}
    </>
  );
}

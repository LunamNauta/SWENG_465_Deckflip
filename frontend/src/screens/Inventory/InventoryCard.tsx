// One saved card's price history. Opened from Inventory; back arrow returns there.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { formatMove, last7Days, shortDate, TrendLine } from '../../components/TrendChart';
import type { Draft, Game } from '../../types/drafts';
import type { CardPriceTrend, MarketData } from '../../types/market';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';

const GAME_LABEL: Record<Game, string> = {
  Pokemon: 'Pokémon',
  Magic: 'Magic: The Gathering',
};

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

export function InventoryCard() {
  const { draftId } = useParams();
  const navigate = useNavigate();
  const id = Number(draftId);

  const [card, setCard] = useState<Draft | null>(null);
  const [trends, setTrends] = useState<CardPriceTrend | null>(null);
  const [tcgplayer, setTcgplayer] = useState<MarketData | null>(null);
  const [loading, setLoading] = useState(true);
  const [levelsLoading, setLevelsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [levelsError, setLevelsError] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isFinite(id)) {
      setError('That card link is invalid.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setLevelsError(null);
    setTcgplayer(null);

    apiRequest<Draft[]>('/api/drafts/getUserDrafts')
      .then(async (drafts) => {
        const found = drafts.find((draft) => draft.id === id) ?? null;
        if (cancelled) return;
        if (!found) {
          setError('That card is not in your inventory.');
          return;
        }
        setCard(found);

        if (found.tcgplayerId == null) {
          setLevelsError('This card was saved without a TCGplayer id, so current listing prices are unavailable.');
          setError('This card was saved without a TCGplayer id, so there is no price history for it.');
          return;
        }

        const tcgParams = new URLSearchParams({
          marketplace: 'tcgplayer',
          tcgplayer_id: String(found.tcgplayerId),
          printing: found.printing,
        });
        setLevelsLoading(true);
        apiRequest<MarketData>(`/api/market/data?${tcgParams}`)
          .then((data) => {
            if (!cancelled) setTcgplayer(data);
          })
          .catch((err: unknown) => {
            if (!cancelled) setLevelsError(errorMessage(err));
          })
          .finally(() => {
            if (!cancelled) setLevelsLoading(false);
          });


        const params = new URLSearchParams({ tcgplayerId: String(found.tcgplayerId) });
        const data = await apiRequest<CardPriceTrend>(`/api/market/trends?${params}`);
        if (!cancelled) setTrends(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const cardPoints = useMemo(
    () => last7Days(trends?.card.points ?? []),
    [trends],
  );
  const cardValues = cardPoints.map((point) => point.marketPrice);
  const latestCard = cardPoints[cardPoints.length - 1];
  const priceLevels = tcgplayer?.priceLevels ?? [];

  return (
    <>
      <div className="detail-nav">
        <button className="btn" type="button" onClick={() => navigate('/inventory')}>
          ← Back to inventory
        </button>
      </div>

      <header className="detail-header">
        {card ? (
          <img
            className="detail-art"
            src={card.imageUrl ?? tcgplayer?.card.imageUrl ?? PLACEHOLDER_IMAGE}
            alt={`${card.cardName} card`}
          />
        ) : null}
        <div className="detail-title">
          <h1>{card?.cardName ?? (loading ? 'Loading…' : 'Card')}</h1>
          {card ? (
            <p>
              {GAME_LABEL[card.game]} · {card.setName}
              {card.cardNumber ? ` · ${card.cardNumber}` : ''}
              {card.printing ? ` · ${card.printing}` : ''}
            </p>
          ) : null}
        </div>
        {latestCard ? (
          <div className="detail-price">
            <strong>{money(latestCard.marketPrice)}</strong>
            <span>{cardValues.length > 1 ? formatMove(cardValues) : 'Latest market price'}</span>
          </div>
        ) : null}
      </header>

      {loading ? <p className="trend-empty">Loading price history…</p> : null}
      {error && !card ? <p className="trend-empty">{error}</p> : null}

      {card ? (
        <div className="detail-layout">
          <section className="card chart-card detail-chart">
            <div className="chart-head">
              <div>
                <h2>Market price · last 7 days</h2>
                <p>
                  {latestCard ? `${money(latestCard.marketPrice)} latest` : 'Each daily market price'}
                  {cardPoints.length > 0 ? ` · ${cardPoints.length} days` : ''}
                </p>
              </div>
            </div>
            {error ? <p className="trend-empty">{error}</p> : null}
            {!error ? (
              <TrendLine
                points={cardPoints.map((point) => ({ date: point.date, value: point.marketPrice }))}
                stroke="var(--cyan)"
                empty="No daily prices for this card in the last 7 days. History is available for cards with a market price of at least $1."
              />
            ) : null}
            {cardPoints.length > 0 ? (
              <div className="legend">
                <span className="pill pill-cyan">
                  <img src="/assets/dot-cyan.svg" alt="" width={6} height={6} />
                  {shortDate(cardPoints[0]!.date)} – {shortDate(cardPoints[cardPoints.length - 1]!.date)}
                </span>
              </div>
            ) : null}
          </section>

          <section className="card detail-side">
            <h2>Current prices · TCGplayer</h2>
            <p className="cell-sub">This exact card’s current listing and market prices.</p>
            {levelsLoading ? <p className="trend-empty">Loading prices…</p> : null}
            {levelsError ? <p className="trend-empty">{levelsError}</p> : null}
            {!levelsLoading && !levelsError && priceLevels.length === 0 ? (
              <p className="trend-empty">No TCGplayer prices found for this card.</p>
            ) : null}
            {priceLevels.length > 0 ? (
              <div className="price-list">
                {priceLevels.map((level) => (
                  <div key={`${level.label}-${level.price}`} className="price-row">
                    <div>
                      <strong>{money(level.price)}</strong>
                      <p className="cell-sub">{level.label.replace(` · ${card.printing}`, '') || 'TCGplayer'}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </>
  );
}
